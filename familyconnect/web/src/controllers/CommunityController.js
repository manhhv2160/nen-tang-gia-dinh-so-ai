import { AuthGuard } from '../components/AuthGuard.js';
import { EnumBinder } from '../components/EnumBinder.js';
import { CommentReportReasons, EnumHelper, PostTypes, ReactionTypes, Roles } from '../constants/Enums.js';
import { Post } from '../models/Post.js';
import { CommunityService } from '../services/CommunityService.js';
import { DateFormatter } from '../utils/DateFormatter.js';

/**
 * Trang bảng tin (feed.html): đăng bài, bình luận, thả cảm xúc.
 * Mọi kiểm tra quyền thật nằm ở community-service (thuộc dòng họ + chính tác giả);
 * controller chỉ ẩn/hiện nút cho gọn giao diện.
 */
export class CommunityController {
  constructor(service = new CommunityService()) {
    this.service = service;
    this.user = null;
    this.familyId = '';
    this.filterType = '';
    this.posts = [];
    this.details = new Map();
    this.userNames = new Map();
    this.loadId = 0;
    // Chỉ mở một trình soạn thảo tại một thời điểm (bài hoặc bình luận).
    this.editingPostId = null;
    this.editingCommentId = null;
    // Bình luận đang mở form báo cáo.
    this.reportingCommentId = null;
  }

  async initFeed() {
    this.user = AuthGuard.require(Roles.FAMILY_MEMBER);
    if (!this.user) return;

    const familySelect = document.getElementById('family');
    const typeSelect = document.getElementById('post-type');
    const message = document.getElementById('feed-message');

    document.getElementById('post-submit').addEventListener('click', () => this.#createPost(message));
    familySelect.addEventListener('change', async () => {
      this.familyId = familySelect.value;
      this.#updateFamilyInUrl();
      await this.#loadFeed(message);
    });
    typeSelect.addEventListener('change', async () => {
      this.filterType = typeSelect.value;
      await this.#loadFeed(message);
    });
    document.getElementById('posts').addEventListener('click', (event) => this.#onPostsClick(event, message));

    try {
      const families = await this.service.listFamilies();
      if (!Array.isArray(families)) throw new TypeError('Phản hồi danh sách dòng họ không hợp lệ');
      if (!families.length) {
        message.textContent = 'Tài khoản chưa có dòng họ để xem.';
        document.getElementById('post-submit').disabled = true;
        return;
      }

      const requested = new URLSearchParams(globalThis.location.search).get('family_id');
      familySelect.replaceChildren();
      for (const family of families) {
        const option = document.createElement('option');
        option.value = family.family_id;
        option.textContent = family.family_name;
        familySelect.appendChild(option);
      }
      this.familyId = families.some((family) => String(family.family_id) === requested)
        ? requested
        : String(families[0].family_id);
      familySelect.value = this.familyId;

      try {
        this.userNames = await this.service.listUserNames();
      } catch {
        this.userNames = new Map();
      }

      await this.#loadFeed(message);
    } catch (error) {
      this.#showError(message, error);
    }
  }

  async #loadFeed(message) {
    const requestId = ++this.loadId;
    this.editingPostId = null;
    this.editingCommentId = null;
    this.reportingCommentId = null;
    message.classList.remove('error');
    message.textContent = 'Đang tải bảng tin...';
    document.getElementById('posts').replaceChildren();

    try {
      const posts = await this.service.listPosts(this.familyId, { postType: this.filterType });
      if (!Array.isArray(posts)) throw new TypeError('Phản hồi danh sách bài viết không hợp lệ');
      const models = posts.map(Post.from);

      const details = await Promise.all(models.map(async (post) => {
        const [comments, reactions] = await Promise.all([
          this.service.listComments(post.post_id),
          this.service.listReactions(post.post_id),
        ]);
        return {
          comments: Array.isArray(comments) ? comments : [],
          reactions: Array.isArray(reactions) ? reactions : [],
        };
      }));
      if (requestId !== this.loadId) return;

      this.posts = models;
      this.details = new Map(models.map((post, index) => [post.post_id, details[index]]));

      const container = document.getElementById('posts');
      container.replaceChildren(...models.map((post) => this.#renderPost(post)));
      EnumBinder.bindAll(container);
      message.textContent = models.length ? '' : 'Chưa có bài đăng nào.';
    } catch (error) {
      if (requestId === this.loadId) this.#showError(message, error);
    }
  }

  async #createPost(message) {
    const typeSelect = document.getElementById('new-type');
    const titleInput = document.getElementById('new-title');
    const contentInput = document.getElementById('new-content');
    const content = contentInput.value.trim();

    if (!content) {
      message.textContent = 'Nội dung bài đăng không được để trống.';
      message.classList.add('error');
      contentInput.focus();
      return;
    }

    const button = document.getElementById('post-submit');
    button.disabled = true;
    message.classList.remove('error');
    message.textContent = 'Đang đăng bài...';
    try {
      await this.service.createPost({
        family_id: this.familyId,
        post_type: typeSelect.value,
        title: titleInput.value.trim() || null,
        content,
      });
      contentInput.value = '';
      titleInput.value = '';
      await this.#loadFeed(message);
      message.textContent = 'Đã đăng bài.';
    } catch (error) {
      this.#showError(message, error);
    } finally {
      button.disabled = false;
    }
  }

  #onPostsClick(event, message) {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const article = button.closest('[data-post-id]');
    const postId = article?.dataset.postId;
    if (!postId) return;

    switch (button.dataset.action) {
      case 'react':
        return void this.#react(postId, button.dataset.value, message);
      case 'comment':
        return void this.#addComment(article, postId, message);
      case 'edit-post':
        this.editingCommentId = null;
        this.reportingCommentId = null;
        this.editingPostId = postId;
        return void this.#replaceArticle(postId);
      case 'cancel-edit-post':
        this.editingPostId = null;
        return void this.#replaceArticle(postId);
      case 'save-post':
        return void this.#savePost(postId, article, message);
      case 'delete-post':
        return void this.#deletePost(postId, message);
      case 'edit-comment':
        this.editingPostId = null;
        this.reportingCommentId = null;
        this.editingCommentId = String(button.dataset.commentId);
        return void this.#replaceArticle(postId);
      case 'cancel-edit-comment':
        this.editingCommentId = null;
        return void this.#replaceArticle(postId);
      case 'save-comment':
        return void this.#saveComment(postId, button.dataset.commentId, article, message);
      case 'delete-comment':
        return void this.#deleteComment(postId, button.dataset.commentId, message);
      case 'report-comment':
        this.editingPostId = null;
        this.editingCommentId = null;
        this.reportingCommentId = String(button.dataset.commentId);
        return void this.#replaceArticle(postId);
      case 'cancel-report':
        this.reportingCommentId = null;
        return void this.#replaceArticle(postId);
      case 'submit-report':
        return void this.#submitReport(postId, button.dataset.commentId, article, message);
      default:
        return undefined;
    }
  }

  async #react(postId, reactionType, message) {
    const current = this.details.get(postId)?.reactions ?? [];
    const mine = current.find((item) => String(item.user_id) === String(this.user.userId));
    message.classList.remove('error');
    try {
      if (mine && mine.reaction_type === reactionType) {
        await this.service.removeReaction(mine.reaction_id);
      } else {
        await this.service.react(postId, reactionType);
      }
      await this.#refreshPost(postId);
    } catch (error) {
      this.#showError(message, error);
    }
  }

  async #addComment(article, postId, message) {
    const input = article.querySelector('[data-comment-input]');
    const content = input?.value.trim() ?? '';
    if (!content) {
      message.textContent = 'Nội dung bình luận không được để trống.';
      message.classList.add('error');
      input?.focus();
      return;
    }

    message.classList.remove('error');
    try {
      const comment = await this.service.createComment(postId, content);
      const detail = this.details.get(postId) ?? { comments: [], reactions: [] };
      detail.comments = [...detail.comments, comment];
      this.details.set(postId, detail);
      input.value = '';
      this.#replaceArticle(postId);
    } catch (error) {
      this.#showError(message, error);
    }
  }

  async #deletePost(postId, message) {
    if (!globalThis.confirm('Xóa bài viết này cùng toàn bộ bình luận và cảm xúc?')) return;
    message.classList.remove('error');
    try {
      await this.service.deletePost(postId);
      this.posts = this.posts.filter((post) => post.post_id !== postId);
      this.details.delete(postId);
      document.querySelector(`[data-post-id="${postId}"]`)?.remove();
      if (!this.posts.length) message.textContent = 'Chưa có bài đăng nào.';
    } catch (error) {
      this.#showError(message, error);
    }
  }

  async #deleteComment(postId, commentId, message) {
    if (!globalThis.confirm('Xóa bình luận này?')) return;
    if (String(this.reportingCommentId) === String(commentId)) {
      this.reportingCommentId = null;
    }
    message.classList.remove('error');
    try {
      await this.service.deleteComment(commentId);
      const detail = this.details.get(postId);
      if (detail) {
        detail.comments = detail.comments.filter((item) => String(item.comment_id) !== String(commentId));
        this.details.set(postId, detail);
      }
      this.#replaceArticle(postId);
    } catch (error) {
      this.#showError(message, error);
    }
  }

  async #refreshPost(postId) {
    const post = this.posts.find((item) => item.post_id === postId);
    if (!post) return;
    const [comments, reactions] = await Promise.all([
      this.service.listComments(postId),
      this.service.listReactions(postId),
    ]);
    this.details.set(postId, {
      comments: Array.isArray(comments) ? comments : [],
      reactions: Array.isArray(reactions) ? reactions : [],
    });
    this.#replaceArticle(postId);
  }

  #replaceArticle(postId) {
    const post = this.posts.find((item) => item.post_id === postId);
    const article = document.querySelector(`[data-post-id="${postId}"]`);
    if (!post || !article) return;
    const next = this.#renderPost(post);
    article.replaceWith(next);
    EnumBinder.bindAll(next);
  }

  #renderPost(post) {
    const detail = this.details.get(post.post_id) ?? { comments: [], reactions: [] };
    const article = document.createElement('article');
    article.className = 'card';
    article.dataset.postId = post.post_id;

    const meta = document.createElement('div');
    meta.className = 'post-meta';
    const author = document.createElement('span');
    author.textContent = `${this.#nameOf(post.user_id)} · ${DateFormatter.formatDate(post.created_at)}`;
    const badge = document.createElement('span');
    badge.className = post.post_type === 'ANNOUNCEMENT' ? 'badge warn' : 'badge';
    badge.dataset.enumLabel = 'PostTypes';
    badge.dataset.value = post.post_type;
    badge.textContent = EnumHelper.label('PostTypes', post.post_type);
    meta.append(author, badge);
    if (post.isAuthor(this.user.userId)) {
      const actions = document.createElement('span');
      actions.className = 'post-actions';
      if (this.editingPostId !== post.post_id) {
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'btn small secondary';
        edit.dataset.action = 'edit-post';
        edit.textContent = 'Sửa bài';
        actions.appendChild(edit);
      }
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn small secondary';
      remove.dataset.action = 'delete-post';
      remove.textContent = 'Xóa bài';
      actions.appendChild(remove);
      meta.appendChild(actions);
    }
    article.appendChild(meta);

    if (this.editingPostId === post.post_id) {
      article.appendChild(this.#renderPostEditor(post));
    } else {
      if (post.hasTitle) {
        const heading = document.createElement('h2');
        heading.textContent = post.title;
        article.appendChild(heading);
      }
      const body = document.createElement('p');
      body.textContent = post.content;
      article.appendChild(body);
      if (post.is_edited) article.appendChild(this.#editedLabel(post.updated_at));
    }

    article.appendChild(this.#renderReactions(detail.reactions));
    article.appendChild(this.#renderCommentComposer(post.post_id));
    article.appendChild(this.#renderComments(post, detail.comments));

    return article;
  }

  #renderReactions(reactions) {
    const row = document.createElement('div');
    row.className = 'row';
    const mine = reactions.find((item) => String(item.user_id) === String(this.user.userId));

    for (const type of EnumHelper.values(ReactionTypes)) {
      const count = reactions.filter((item) => item.reaction_type === type).length;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = mine?.reaction_type === type ? 'btn small' : 'btn secondary small';
      button.dataset.action = 'react';
      button.dataset.value = type;
      button.textContent = count ? `${EnumHelper.label('ReactionTypes', type)} ${count}` : EnumHelper.label('ReactionTypes', type);
      row.appendChild(button);
    }
    return row;
  }

  #renderCommentComposer(postId) {
    const section = document.createElement('section');
    section.className = 'comment-composer';

    const label = document.createElement('label');
    label.htmlFor = `comment-input-${postId}`;
    label.textContent = 'Viết bình luận';

    const row = document.createElement('div');
    row.className = 'composer-row';

    const input = document.createElement('textarea');
    input.id = `comment-input-${postId}`;
    input.rows = 2;
    input.placeholder = 'Chia sẻ suy nghĩ của bạn...';
    input.maxLength = 5000;
    input.dataset.commentInput = 'true';

    const send = document.createElement('button');
    send.type = 'button';
    send.className = 'btn small';
    send.dataset.action = 'comment';
    send.textContent = 'Gửi';

    row.append(input, send);
    section.append(label, row);
    return section;
  }

  #renderComments(post, comments) {
    const section = document.createElement('section');
    section.className = 'comments-block';

    const head = document.createElement('div');
    head.className = 'comments-head';
    const title = document.createElement('h3');
    title.textContent = `Bình luận (${comments.length})`;
    head.appendChild(title);
    section.appendChild(head);

    const list = document.createElement('div');
    list.className = 'comment-list';

    if (!comments.length) {
      const empty = document.createElement('p');
      empty.className = 'comments-empty';
      empty.textContent = 'Chưa có bình luận nào. Hãy là người đầu tiên!';
      list.appendChild(empty);
    }

    const canModerate = EnumHelper.roleAtLeast(this.user.role, Roles.FAMILY_ADMIN);
    const canDeleteAnyComment = this.user.role === Roles.SYSTEM_ADMIN;

    for (const comment of comments) {
      const item = document.createElement('div');
      item.className = 'comment';

      const meta = document.createElement('div');
      meta.className = 'comment-head';

      const name = document.createElement('span');
      name.className = 'comment-author';
      name.textContent = this.#nameOf(comment.user_id);
      meta.appendChild(name);

      if (this.#isEdited(comment)) {
        meta.appendChild(this.#editedLabel(comment.updated_at));
      }

      if (canModerate && Number(comment.report_count) > 0) {
        const badge = document.createElement('span');
        badge.className = 'badge warn';
        badge.textContent = `Bị báo cáo ${comment.report_count}`;
        meta.appendChild(badge);
      }

      const isEditing = String(comment.comment_id) === String(this.editingCommentId);

      if (!isEditing) {
        const actions = document.createElement('span');
        actions.className = 'comment-actions';
        const isMine = String(comment.user_id) === String(this.user.userId);

        if (isMine) {
          const edit = document.createElement('button');
          edit.type = 'button';
          edit.className = 'btn small secondary';
          edit.dataset.action = 'edit-comment';
          edit.dataset.commentId = comment.comment_id;
          edit.textContent = 'Sửa';

          const remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'btn small secondary';
          remove.dataset.action = 'delete-comment';
          remove.dataset.commentId = comment.comment_id;
          remove.textContent = 'Xóa';

          actions.append(edit, remove);
        } else if (comment.reported_by_me) {
          const reported = document.createElement('span');
          reported.className = 'reported';
          reported.textContent = 'Đã báo cáo';
          actions.appendChild(reported);
        } else {
          const report = document.createElement('button');
          report.type = 'button';
          report.className = 'btn small secondary';
          report.dataset.action = 'report-comment';
          report.dataset.commentId = comment.comment_id;
          report.textContent = 'Báo cáo';
          actions.appendChild(report);
        }

        if (!isMine && canDeleteAnyComment) {
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'btn small secondary';
          remove.dataset.action = 'delete-comment';
          remove.dataset.commentId = comment.comment_id;
          remove.textContent = 'Xóa';
          actions.appendChild(remove);
        }

        meta.appendChild(actions);
      }

      item.appendChild(meta);

      if (isEditing) {
        const input = document.createElement('input');
        input.value = comment.content;
        input.maxLength = 5000;
        input.dataset.editCommentId = comment.comment_id;

        const row = document.createElement('span');
        row.className = 'row';

        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'btn small';
        save.dataset.action = 'save-comment';
        save.dataset.commentId = comment.comment_id;
        save.textContent = 'Lưu';

        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'btn small secondary';
        cancel.dataset.action = 'cancel-edit-comment';
        cancel.dataset.commentId = comment.comment_id;
        cancel.textContent = 'Hủy';

        row.append(save, cancel);
        item.append(input, row);
      } else {
        const body = document.createElement('div');
        body.className = 'comment-body';
        body.textContent = comment.content;
        item.appendChild(body);
      }

      if (String(comment.comment_id) === String(this.reportingCommentId)) {
        item.appendChild(this.#renderReportForm(comment));
      }

      list.appendChild(item);
    }

    section.appendChild(list);
    return section;
  }

  #renderReportForm(comment) {
    const box = document.createElement('div');
    box.className = 'report-form';

    const reasonLabel = document.createElement('label');
    reasonLabel.textContent = 'Lý do báo cáo';

    const reason = document.createElement('select');
    reason.dataset.reportField = 'reason';
    reason.required = true;
    reason.setAttribute('aria-label', 'Lý do báo cáo');

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = '-- Chọn lý do --';
    reason.appendChild(placeholder);

    for (const value of EnumHelper.values(CommentReportReasons)) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = EnumHelper.label('CommentReportReasons', value);
      reason.appendChild(option);
    }

    const detailsLabel = document.createElement('label');
    detailsLabel.textContent = 'Mô tả thêm (không bắt buộc)';

    const details = document.createElement('textarea');
    details.rows = 2;
    details.maxLength = 1000;
    details.dataset.reportField = 'details';
    details.placeholder = 'Ví dụ: bình luận quảng cáo, xúc phạm người khác...';

    const row = document.createElement('p');
    row.className = 'row';

    const send = document.createElement('button');
    send.type = 'button';
    send.className = 'btn small';
    send.dataset.action = 'submit-report';
    send.dataset.commentId = comment.comment_id;
    send.textContent = 'Gửi báo cáo';

    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn small secondary';
    cancel.dataset.action = 'cancel-report';
    cancel.dataset.commentId = comment.comment_id;
    cancel.textContent = 'Hủy';

    row.append(send, cancel);
    box.append(reasonLabel, reason, detailsLabel, details, row);
    return box;
  }

  async #submitReport(postId, commentId, article, message) {
    const reason = article.querySelector('[data-report-field="reason"]')?.value;
    const details = article.querySelector('[data-report-field="details"]')?.value.trim() ?? '';

    if (!reason) {
      message.textContent = 'Vui lòng chọn lý do báo cáo.';
      message.classList.add('error');
      return;
    }

    const submit = article.querySelector('[data-action="submit-report"]');
    if (submit) submit.disabled = true;
    message.classList.remove('error');
    message.textContent = 'Đang gửi báo cáo...';
    try {
      await this.service.reportComment(commentId, {
        reason,
        details: details || null,
      });
      this.#markReported(postId, commentId);
      this.reportingCommentId = null;
      this.#replaceArticle(postId);
      message.textContent = 'Đã gửi báo cáo. Cảm ơn bạn đã giúp giữ bảng tin an toàn.';
    } catch (error) {
      if (error?.statusCode === 409) {
        this.#markReported(postId, commentId);
        this.reportingCommentId = null;
        this.#replaceArticle(postId);
        message.textContent = 'Bạn đã báo cáo bình luận này trước đó.';
        return;
      }
      this.#showError(message, error);
    } finally {
      if (submit?.isConnected) submit.disabled = false;
    }
  }

  #markReported(postId, commentId) {
    const detail = this.details.get(postId);
    if (!detail) return;

    detail.comments = detail.comments.map((item) => {
      if (String(item.comment_id) !== String(commentId)) return item;
      const current = Number(item.report_count ?? 0);
      return {
        ...item,
        reported_by_me: true,
        report_count: item.reported_by_me ? current : Math.max(current + 1, 1),
      };
    });
    this.details.set(postId, detail);
  }

  /** Nhãn "đã chỉnh sửa" chỉ hiện khi updated_at lớn hơn created_at. */
  #editedLabel(updatedAt) {
    const label = document.createElement('span');
    label.className = 'edited';
    label.textContent = 'đã chỉnh sửa';
    if (updatedAt) label.title = `Cập nhật lúc ${new Date(updatedAt).toLocaleString('vi-VN')}`;
    return label;
  }

  #isEdited(item) {
    if (typeof item?.is_edited === 'boolean') return item.is_edited;
    const created = Date.parse(item?.created_at);
    const updated = Date.parse(item?.updated_at);
    return Number.isFinite(created) && Number.isFinite(updated) && updated > created;
  }

  #renderPostEditor(post) {
    const box = document.createElement('div');
    box.className = 'edit-form';

    const grid = document.createElement('div');
    grid.className = 'form-grid';

    const typeWrap = document.createElement('div');
    const typeLabel = document.createElement('label');
    typeLabel.textContent = 'Loại bài';
    const type = document.createElement('select');
    type.dataset.editField = 'post_type';
    for (const value of EnumHelper.values(PostTypes)) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = EnumHelper.label('PostTypes', value);
      type.appendChild(option);
    }
    type.value = post.post_type;
    typeWrap.append(typeLabel, type);

    const titleWrap = document.createElement('div');
    const titleLabel = document.createElement('label');
    titleLabel.textContent = 'Tiêu đề (không bắt buộc)';
    const title = document.createElement('input');
    title.dataset.editField = 'title';
    title.maxLength = 255;
    title.value = post.title ?? '';
    titleWrap.append(titleLabel, title);
    grid.append(typeWrap, titleWrap);

    const contentLabel = document.createElement('label');
    contentLabel.textContent = 'Nội dung';
    const content = document.createElement('textarea');
    content.dataset.editField = 'content';
    content.rows = 3;
    content.maxLength = 10000;
    content.value = post.content;

    const row = document.createElement('p');
    row.className = 'row';
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'btn small';
    save.dataset.action = 'save-post';
    save.textContent = 'Lưu bài';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn small secondary';
    cancel.dataset.action = 'cancel-edit-post';
    cancel.textContent = 'Hủy';
    row.append(save, cancel);

    box.append(grid, contentLabel, content, row);
    return box;
  }

  async #savePost(postId, article, message) {
    const post = this.posts.find((item) => item.post_id === postId);
    if (!post) return;
    const field = (name) => article.querySelector(`[data-edit-field="${name}"]`);
    const contentInput = field('content');
    const content = contentInput?.value.trim() ?? '';
    if (!content) {
      message.textContent = 'Nội dung bài đăng không được để trống.';
      message.classList.add('error');
      contentInput?.focus();
      return;
    }

    message.classList.remove('error');
    try {
      const updated = await this.service.updatePost(postId, {
        post_type: field('post_type')?.value ?? post.post_type,
        title: field('title')?.value.trim() || null,
        content,
      });
      this.posts = this.posts.map((item) => (item.post_id === postId ? Post.from(updated) : item));
      this.editingPostId = null;
      this.#replaceArticle(postId);
      message.textContent = 'Đã cập nhật bài viết.';
    } catch (error) {
      this.#showError(message, error);
    }
  }

  async #saveComment(postId, commentId, article, message) {
    const input = article.querySelector(`[data-edit-comment-id="${commentId}"]`);
    const content = input?.value.trim() ?? '';
    if (!content) {
      message.textContent = 'Nội dung bình luận không được để trống.';
      message.classList.add('error');
      input?.focus();
      return;
    }

    message.classList.remove('error');
    try {
      const updated = await this.service.updateComment(commentId, content);
      const detail = this.details.get(postId);
      if (detail) {
        detail.comments = detail.comments.map((item) => (
          String(item.comment_id) === String(commentId) ? { ...item, ...updated } : item
        ));
        this.details.set(postId, detail);
      }
      this.editingCommentId = null;
      this.#replaceArticle(postId);
      message.textContent = 'Đã cập nhật bình luận.';
    } catch (error) {
      this.#showError(message, error);
    }
  }

  #nameOf(userId) {
    if (String(userId) === String(this.user.userId)) return 'Bạn';
    return this.userNames.get(String(userId)) || `Thành viên #${userId}`;
  }

  #showError(message, error) {
    message.textContent = this.#errorText(error);
    message.classList.add('error');
  }

  #errorText(error) {
    const fields = error?.data?.fields;
    if (fields && typeof fields === 'object') {
      const first = Object.entries(fields)[0];
      if (first) return `${first[0]}: ${first[1]}`;
    }
    return error?.message ?? 'Đã xảy ra lỗi';
  }

  #updateFamilyInUrl() {
    const url = new URL(globalThis.location.href);
    url.searchParams.set('family_id', this.familyId);
    globalThis.history.replaceState(null, '', url);
  }
}

if (typeof document !== 'undefined') {
  const controller = new CommunityController();
  if (document.body?.dataset.page === 'feed') controller.initFeed();
  EnumBinder.bindAll();
}// Bảng tin, bình luận, thả cảm xúc
