import { $, api, loadConfig, onSubmit } from './ui.ts';

let signup = false;
const form = $<HTMLFormElement>('#form');
const nameInput = $<HTMLInputElement>('[name=name]');
const password = $<HTMLInputElement>('[name=password]');

function setMode(next: boolean) {
  signup = next;
  const label = signup ? 'Create account' : 'Log in';
  $('#title').textContent = label;
  $('#submit').textContent = label;
  $('#switch').textContent = signup ? 'Log in instead' : 'Create an account instead';
  $('#name-field').hidden = !signup;
  $('#hint').hidden = !signup;
  nameInput.disabled = !signup;
  password.autocomplete = signup ? 'new-password' : 'current-password';
  password.minLength = signup ? 10 : 0;
  $('.error').textContent = '';
}

$('#switch').addEventListener('click', () => setMode(!signup));
onSubmit(form, async (data) => {
  await api(signup ? '/signup' : '/login', data);
  location.href = '/app';
});
// Someone arriving from the landing page form most likely has no account yet.
setMode(sessionStorage.getItem('draft') !== null);
loadConfig();
