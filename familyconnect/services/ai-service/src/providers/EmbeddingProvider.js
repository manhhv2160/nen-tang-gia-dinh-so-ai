// Tạo vector cho tìm kiếm ngữ nghĩa

import { tokenize } from '../services/SummarizationService.js';
import { config } from '../config/index.js';

const DIMS = 256;

function hashToken(token) {
  // FNV-1a 32-bit
  let h = 2166136261;
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function vectorize(text) {
  const vec = new Float32Array(DIMS);
  const tokens = tokenize(text);
  if (!tokens.length) return vec;
  for (const token of tokens) {
    const h = hashToken(token);
    const idx = h % DIMS;
    const sign = ((h >>> 8) & 1) === 0 ? 1 : -1;
    // trọng số nhẹ theo độ dài token để giảm nhiễu từ token quá ngắn
    const weight = token.length <= 2 ? 0.5 : 1;
    vec[idx] += sign * weight;
  }
  // L2 normalize
  let norm = 0;
  for (let i = 0; i < DIMS; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm > 0) for (let i = 0; i < DIMS; i++) vec[i] /= norm;
  return vec;
}

function cosineSimilarity(a, b) {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot; // đã normalize
}

export const EmbeddingProvider = {
  isEnabled() {
    return config.embedding.provider !== 'none';
  },

  mode() {
    if (!this.isEnabled()) return 'KEYWORD';
    return config.embedding.provider === 'local' ? 'SEMANTIC' : `SEMANTIC_${config.embedding.provider.toUpperCase()}`;
  },

  async embed(text) {
    // provider local: tính đồng bộ, bọc Promise để giữ interface thống nhất
    return vectorize(String(text ?? ''));
  },

  async embedMany(texts) {
    return Promise.all(texts.map((t) => this.embed(t)));
  },

  cosineSimilarity,
};