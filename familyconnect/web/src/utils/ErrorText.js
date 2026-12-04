export function errorText(error) {
  const fields = error?.data?.fields;
  if (fields && typeof fields === 'object') {
    const first = Object.entries(fields)[0];
    if (first) return `${first[0]}: ${first[1]}`;
  }
  return error?.message ?? 'Đã xảy ra lỗi';
}
