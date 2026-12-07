document.addEventListener('DOMContentLoaded', () => {
  setInterval(() => {
    const now = new Date();
    const format = now.getFullYear() + '.' +
      String(now.getMonth() + 1).padStart(2, '0') + '.' +
      String(now.getDate()).padStart(2, '0') + ' // ' +
      String(now.getHours()).padStart(2, '0') + ':' +
      String(now.getMinutes()).padStart(2, '0') + ':' +
      String(now.getSeconds()).padStart(2, '0');
    const el = document.getElementById('sys-time');
    if (el) el.textContent = format;

    const pulse = document.getElementById('sys-pulse');
    if (pulse) pulse.classList.toggle('opacity-50');
  }, 1000);
});
