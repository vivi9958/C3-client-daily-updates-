// CP Billing System in the browser: runs the SAME Python code as the PC (CP_Billing_System) with Pyodide.
// Messages in : {cmd:'run', sys:ArrayBuffer(zip of the system + data), weights:[{path,file}], gen:[{path,file}], extra:[{path,file}], args:{...}}
// Messages out: {t:'log',s} {t:'stage',s} {t:'done',ok,zip,name,log} {t:'err',s}
import {loadPyodide} from 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide.mjs';
const post = (t, d) => postMessage(Object.assign({t}, d || {}));

const DRIVER = `
import sys, os, json, time, shutil, traceback
sys.path.insert(0, '/sys')
os.environ['HOME'] = '/home/pyodide'
import pandas as pd
a = json.loads(BILL_ARGS)
import run_billing
from cpb import core
y, mo = map(int, a['month'].split('-'))
start, end = core.period_dates(y, mo, a['period'])
ok = False
try:
    ok, ctx = run_billing.run(a['mode'], a['weights'], a['gen'], start, end, out='/out', register=False,
                              local_card=a.get('card') or None, billing_sheet=a.get('bsheet') or None, accounts=a.get('accounts') or None,
                              check_only=bool(a.get('check')), orders=a.get('orders') or None)
except Exception:
    traceback.print_exc()
if os.path.isdir('/out') and os.listdir('/out'):
    shutil.make_archive('/tmp/result', 'zip', '/out')
ok
`;

self.onmessage = async (e) => {
  const m = e.data;
  if (m.cmd !== 'run') return;
  try {
    const t0 = performance.now();
    post('stage', {s: 'Starting Python in the browser (first time about 10-20 s, faster later)'});
    const py = await loadPyodide({stdout: s => post('log', {s}), stderr: s => post('log', {s})});
    await py.loadPackage(['pandas', 'numpy', 'micropip']);
    await py.runPythonAsync("import micropip\nawait micropip.install(['openpyxl', 'xlsxwriter'])");
    post('stage', {s: 'Unpacking the billing system (' + ((performance.now() - t0) / 1000).toFixed(0) + ' s)'});
    py.unpackArchive(m.sys, 'zip', {extractDir: '/sys'});
    const FS = py.FS, WFS = FS.filesystems.WORKERFS;
    const mount = (dir, items) => {               // files are read lazily from your disk - only the ones the run needs
      FS.mkdirTree(dir);
      if (items.length) FS.mount(WFS, {blobs: items.map(x => ({name: x.path, data: x.file}))}, dir);
    };
    mount('/in/weights', m.weights); mount('/in/gen', m.gen); mount('/in/extra', m.extra || []);
    post('stage', {s: 'Running the billing'});
    py.globals.set('BILL_ARGS', JSON.stringify(m.args));
    const ok = await py.runPythonAsync(DRIVER);
    let zip = null;
    try { zip = py.FS.readFile('/tmp/result.zip'); } catch (_) {}
    post('done', {ok: !!ok, zip: zip ? zip.buffer : null, secs: Math.round((performance.now() - t0) / 1000)}, );
  } catch (err) {
    post('err', {s: String(err && err.message || err)});
  }
};
