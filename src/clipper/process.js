const { execFile, spawn } = require('node:child_process');
const path = require('node:path');

// Stopt ook de programma's die het programma zelf weer heeft gestart, zoals ffmpeg binnen yt-dlp.
function killTree(pid) {
  execFile(path.join(process.env.SystemRoot, 'System32', 'taskkill.exe'), ['/pid', String(pid), '/t', '/f'], { windowsHide: true }, () => {});
}

// Start een programma en geeft de uitvoer terug als Buffer. onLine krijgt elke regel van stdout,
// onData de ruwe stukken; in dat geval wordt niets verzameld.
// feed schrijft de invoer zelf, stukje voor stukje; mislukt dat, dan stopt het programma.
function run(file, args, { input, feed, signal, env, cwd, onLine, onData } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Geannuleerd'));
      return;
    }
    const child = spawn(file, args, { windowsHide: true, env: env ?? process.env, cwd });
    const abort = () => { if (child.pid) killTree(child.pid); };
    signal?.addEventListener('abort', abort, { once: true });
    const output = [];
    let errors = '';
    let rest = '';
    let feedError = null;
    child.stdout.on('data', (chunk) => {
      if (onData) onData(chunk);
      else if (onLine) {
        const lines = (rest + chunk.toString('utf8')).split(/\r?\n/);
        rest = lines.pop();
        lines.forEach(onLine);
      } else output.push(chunk);
    });
    child.stderr.on('data', (chunk) => { errors = (errors + chunk).slice(-4000); });
    child.on('error', reject);
    // Pas bij 'close' zijn de bestanden losgelaten en kan de aanroeper opruimen.
    child.on('close', (code) => {
      signal?.removeEventListener('abort', abort);
      if (signal?.aborted) reject(new Error('Geannuleerd'));
      else if (feedError) reject(feedError);
      else if (code === 0) resolve(Buffer.concat(output));
      else reject(Object.assign(new Error(`${file} stopte met code ${code}: ${errors}`), { stdout: Buffer.concat(output), stderr: errors }));
    });
    // Stopt het programma voordat alle invoer gelezen is, dan meldt 'close' de echte fout.
    child.stdin.on('error', () => {});
    if (feed) {
      feed(child.stdin).then(() => child.stdin.end(), (error) => {
        feedError = error;
        abort();
      });
    } else child.stdin.end(input);
  });
}

module.exports = { run };
