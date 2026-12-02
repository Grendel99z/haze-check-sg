// Bundles index.html + styles.css + js/*.js into single-file pages in dist/.
//   dist/haze-check-sg.artifact.html  skeleton-less, for the Artifact tool
//   dist/haze-check-sg.html           complete document, host anywhere
// Run: node build.js
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');

const html = read('index.html');
const main = html.match(/<main[\s\S]*?<\/main>/)[0];
const noscript = html.match(/<noscript>[\s\S]*?<\/noscript>/)[0];
const css = read('styles.css');
const js = ['js/bands.js', 'js/api.js', 'js/app.js'].map(read).join('\n');
if (/<\/script>/i.test(js)) throw new Error('JS contains </script>');

const head = [
  '<title>Haze Check SG</title>',
  '<meta name="claude:viewport-fit-sides" content="cover">',
  '<style>', css, '</style>'
].join('\n');
const body = [main, noscript, '<script>', js, '</script>'].join('\n');

fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist', 'haze-check-sg.artifact.html'), head + '\n' + body + '\n');
fs.writeFileSync(path.join(__dirname, 'dist', 'haze-check-sg.html'), [
  '<!doctype html>', '<html lang="en">', '<head>',
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
  '<meta name="description" content="Live PM2.5 air quality for Singapore\'s five regions, with NEA-based advice on which outdoor activities are OK right now.">',
  '<meta name="theme-color" content="#0f3d5e">',
  head, '</head>', '<body>', body, '</body>', '</html>', ''
].join('\n'));
console.log('built dist/haze-check-sg.artifact.html and dist/haze-check-sg.html');
