// Electron helper for scripts/brand-icons.mjs: renders SVG files to PNG at an exact pixel size.
// Usage: electron scripts/brand-rasterize.cjs '[{"src":"a.svg","size":1024,"dest":"a.png"}]'
const { app, BrowserWindow } = require('electron');
const { readFileSync, writeFileSync } = require('node:fs');

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const jobs = JSON.parse(process.argv[process.argv.length - 1]);
  const max = Math.max(...jobs.map((j) => j.size));
  // one window for every job: a fresh window per job made later loads fail with ERR_FAILED
  const win = new BrowserWindow({
    show: false, width: max, height: max, useContentSize: true, transparent: true, frame: false,
    webPreferences: { offscreen: true, deviceScaleFactor: 1 },
  });
  for (const { src, size, dest } of jobs) {
    const data = Buffer.from(readFileSync(src)).toString('base64');
    const html = `<html><body style="margin:0;background:transparent"><img style="display:block;width:${size}px;height:${size}px" src="data:image/svg+xml;base64,${data}"></body></html>`;
    await win.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'));
    await new Promise((r) => setTimeout(r, 300));
    const img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
    const png = img.getSize().width === size ? img : img.resize({ width: size, height: size, quality: 'best' });
    writeFileSync(dest, png.toPNG());
    console.log('wrote', dest, png.getSize());
  }
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
