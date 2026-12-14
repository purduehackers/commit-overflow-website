// The <time> element is the only source of the launch instant.
const launch = document.querySelector('time');
const start = Date.parse(launch.dateTime);
const timer = document.querySelector('.timer');
const statusText = document.querySelector('#status');
const remaining = document.querySelector('#remaining');
const digits = document.querySelector('.digits');
const units = ['days', 'hours', 'minutes', 'seconds'];

// Each integer is one row of a 5x7 pixel digit, most significant bit first.
const glyphs = [
  [14, 17, 17, 17, 17, 17, 14],
  [4, 12, 4, 4, 4, 4, 14],
  [14, 17, 1, 6, 8, 16, 31],
  [30, 1, 1, 14, 1, 1, 30],
  [2, 6, 10, 18, 31, 2, 2],
  [31, 16, 16, 30, 1, 1, 30],
  [14, 16, 16, 30, 17, 17, 14],
  [31, 1, 2, 4, 8, 8, 8],
  [14, 17, 17, 14, 17, 17, 14],
  [14, 17, 17, 15, 1, 1, 14],
].map((rows) =>
  rows
    .map((bits, y) => {
      let path = '';
      for (let x = 0; x < 5; x++) {
        if (bits & (16 >> x)) path += `M${x} ${y}h1v1h-1Z`;
      }
      return path;
    })
    .join(''),
);

const displays = units.map((unit) => {
  const part = document.createElement('div');
  part.className = 'part';
  part.innerHTML = `<svg viewBox="0 0 12 7" focusable="false"><path/><path transform="translate(7)"/></svg><span>${unit}</span>`;
  digits.append(part);
  return part.querySelectorAll('path');
});

let timeout;
function render() {
  clearTimeout(timeout);
  const ms = start - Date.now();
  if (ms <= 0) {
    timer.hidden = true;
    launch.hidden = true;
    statusText.textContent = 'Commit Overflow has started';
    return;
  }

  const seconds = Math.ceil(ms / 1000);
  const values = [
    Math.floor(seconds / 86400),
    Math.floor(seconds / 3600) % 24,
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ];
  if (values[0] > 99) {
    statusText.textContent = 'Starts on';
    timer.hidden = true;
  } else {
    statusText.textContent = 'Starts in';
    launch.hidden = false;
    values.forEach((value, i) => {
      displays[i][0].setAttribute('d', glyphs[Math.floor(value / 10)]);
      displays[i][1].setAttribute('d', glyphs[value % 10]);
    });
    remaining.textContent = values
      .map((n, i) => n + ' ' + (n === 1 ? units[i].slice(0, -1) : units[i]))
      .join(', ');
    timer.hidden = false;
  }
  timeout = setTimeout(render, ms % 1000 || 1000);
}

if (Number.isFinite(start)) {
  render();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(timeout);
    else render();
  });
}
