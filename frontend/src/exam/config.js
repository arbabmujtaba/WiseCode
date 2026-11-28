// Tiny module loaded by the online app: asks the server which mode it runs in.
// Kept separate from api.js so the online bundle doesn't include the exam API client.
import axiosClient from '../api/client';

// Resolves to the exam config when the server runs in exam mode, otherwise null.
// { mode: 'online' }, a 404 (older backend) or a network error all mean online mode.
export const fetchExamConfig = async () => {
  try {
    const { data } = await axiosClient.get('/exam/config', { timeout: 60000 });
    return data?.mode === 'exam' ? data : null;
  } catch {
    return null;
  }
};
