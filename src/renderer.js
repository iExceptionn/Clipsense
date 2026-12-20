const statusText = document.getElementById('status');
const button = document.getElementById('action');
const api = window.clipsense;

const views = {
  idle: () => ({ text: '' }),
  disabled: () => ({ text: 'Ontwikkelversie: updates staan uit' }),
  checking: () => ({ text: 'Zoeken naar updates…' }),
  current: () => ({ text: 'Je hebt de nieuwste versie', label: 'Zoek naar updates' }),
  downloading: (s) => ({ text: `Versie ${s.version} downloaden… ${s.percent}%` }),
  ready: (s) => ({ text: `Versie ${s.version} staat klaar`, label: 'Nu updaten', primary: true }),
  error: () => ({ text: 'Updaten is niet gelukt. Controleer je internetverbinding.', label: 'Opnieuw proberen' }),
};

function render(status) {
  const view = views[status.state](status);
  statusText.textContent = view.text;
  button.hidden = !view.label;
  button.textContent = view.label ?? '';
  button.classList.toggle('primary', Boolean(view.primary));
  button.onclick = view.primary ? api.installUpdate : api.checkForUpdate;
}

api.onUpdateStatus(render);
api.updateStatus().then(render);
api.version().then((v) => { document.getElementById('version').textContent = v; });
