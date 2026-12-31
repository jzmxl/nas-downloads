// Runs inside the real app in the simulator, signed in to test/fake-nas.js, and reports back to it.
const wait = ms => new Promise(r => setTimeout(r, ms)), out = {};
for (let i = 0; i < 80 && !S.ready; i++) await wait(500);
out.connected = S.ready && !S.demo; out.drives = document.querySelectorAll('.bay[data-d]').length;
openInFiles('/photo/Coast walk'); await wait(5000);
const pics = [...document.querySelectorAll('.tile img')]; out.thumbs = [pics.filter(i => i.naturalWidth > 0).length, pics.length];
openInFiles('/documents'); await wait(2500);
await fromPhone('files'); await wait(1500);
out.uploadShown = (FM.items || []).some(f => f.name === 'From my phone.bin');
const text = await S.nas.raw(FS + 'Download', 'download', { mode: J('open'), path: J(['/documents/Packing list.txt']) }, 2); out.text = text.includes('Raincoats');
await toPhone([{ name: 'Packing list.txt', path: '/documents/Packing list.txt', size: 80 }], 'preview');
out.jobs = JOBS.map(j => [j.title, j.state, j.why || '']);
await native({ op: 'http', url: S.nas.base + '/test/report', headers: {}, body: JSON.stringify(out) });
return JSON.stringify(out);
