import qrcode from '../node_modules/qrcode-generator/dist/qrcode.mjs';
import { qrSvg } from '../web/qr.js';

const $ = (id) => document.getElementById(id);
let shownAddresses = '', editingAdmin = false, first = true;

function button(label, cls, fn) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `btn ${cls}`;
  b.textContent = label;
  b.onclick = () => fn(b);
  return b;
}

function draw(s) {
  if (!s) return;
  $('state').classList.toggle('on', s.running);
  $('title').textContent = s.running ? 'Server ishlamoqda' : 'Server to‘xtagan';
  $('info').textContent = s.running ? `Ulangan o‘yinchilar: ${s.online}. Ketayotgan o‘yinlar: ${s.live}` : 'O‘yinchilar hozir kira olmaydi.';
  $('toggle').textContent = s.running ? 'To‘xtatish' : 'Ishga tushirish';
  $('error').textContent = s.error ?? '';
  $('addresses-box').hidden = !s.running;
  if (first) { $('port').value = s.port; $('login').value = s.admin ?? 'admin'; first = false; }

  const key = JSON.stringify(s.addresses);
  if (key !== shownAddresses) {
    shownAddresses = key;
    $('addresses').replaceChildren(...s.addresses.map((a, i) => {
      const url = document.createElement('div');
      url.className = 'url';
      const name = document.createElement('small');
      name.textContent = a.name;
      url.append(a.url, name);
      const tools = document.createElement('div');
      tools.className = 'tools';
      const main = i === 0 ? 'primary' : '';
      tools.append(
        button('Manzilni nusxalash', main, async (b) => {
          await window.server.copy(i);
          b.textContent = 'Nusxalandi';
          setTimeout(() => { b.textContent = 'Manzilni nusxalash'; }, 1500);
        }),
        button('Web sahifani ochish', '', () => window.server.open(i, 'player')),
        button('Boshqaruv panelini ochish', '', () => window.server.open(i, 'admin')));
      const box = document.createElement('div');
      box.className = 'address';
      const qr = document.createElement('details');
      const label = document.createElement('summary');
      label.textContent = 'QR kod';
      qr.append(label, qrSvg(qrcode, a.url));
      qr.open = i === 0;
      box.append(url, tools, qr);
      return box;
    }));
  }

  $('admin-box').classList.toggle('need', !s.admin);
  $('admin-title').textContent = s.admin ? 'Administrator' : 'Avval administrator yarating';
  $('admin-hint').textContent = s.admin ? `Login: ${s.admin}` : 'Shu login va parol bilan boshqaruv paneliga kirasiz.';
  $('admin-show').hidden = !s.admin || editingAdmin;
  $('admin-form').hidden = Boolean(s.admin) && !editingAdmin;
}

$('toggle').onclick = async () => { $('toggle').disabled = true; draw(await window.server.toggle()); $('toggle').disabled = false; };
$('port-form').onsubmit = async (e) => { e.preventDefault(); draw(await window.server.setPort($('port').value)); };
$('admin-show').onclick = async () => { editingAdmin = true; draw(await window.server.status()); $('login').focus(); };
$('admin-form').onsubmit = async (e) => {
  e.preventDefault();
  const r = await window.server.setAdmin($('login').value, $('password').value);
  $('admin-error').textContent = r.error ?? '';
  if (r.error) return;
  $('password').value = '';
  editingAdmin = false;
  draw(r.status);
};

const poll = async () => draw(await window.server.status());
poll();
setInterval(poll, 2000);
