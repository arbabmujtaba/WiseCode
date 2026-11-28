// Helpers shared by WebSocket upgrade handlers.

const parseCookies = (header = '') =>
  Object.fromEntries(
    header
      .split(';')
      .map((p) => p.trim().split('='))
      .filter(([k, v]) => k && v !== undefined)
      .map(([k, ...v]) => {
        try {
          return [k, decodeURIComponent(v.join('='))];
        } catch {
          return [k, v.join('=')];
        }
      })
  );

const rejectUpgrade = (socket, status, message) => {
  socket.write(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Type: text/plain\r\n\r\n${message}`);
  socket.destroy();
};

module.exports = { parseCookies, rejectUpgrade };
