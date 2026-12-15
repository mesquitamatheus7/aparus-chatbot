import { randomBytes, scryptSync, createHash, timingSafeEqual } from 'node:crypto';
import { AgendaError, text } from './agenda.js';

const hash = value => createHash('sha256').update(value).digest('hex');
const secure = (a, b) => timingSafeEqual(Buffer.from(a), Buffer.from(b));
export function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}
function verify(password, stored) {
  if (!stored) return false;
  const [salt, expected] = stored.split(':');
  if (!salt || !/^[a-f0-9]{128}$/.test(expected || '')) return false;
  return secure(scryptSync(password, salt, 64).toString('hex'), expected);
}
export function login(workspace, config, username, password, now = new Date()) {
  if (typeof username !== 'string' || typeof password !== 'string' || username.length > 80 || password.length > 256) throw new AgendaError('Usuário ou senha inválidos.', 401);
  const admin = username === config.adminUser && secure(hash(password), hash(config.adminPassword));
  const account = (workspace.accounts || []).find(a => a.username === username && a.active && verify(password, a.passwordHash));
  if (!admin && !account) throw new AgendaError('Usuário ou senha inválidos.', 401);
  const actor = admin ? { role:'admin', name:'Administrador' } : { role:'barber', barberId:account.barberId, name:account.name };
  const token = randomBytes(32).toString('hex');
  workspace.sessions ||= [];
  workspace.sessions = workspace.sessions.filter(s => s.expires > now.getTime());
  workspace.sessions.push({ tokenHash:hash(token), actor, expires:now.getTime() + 8 * 3600000 });
  return { token, actor };
}
export function actorFor(workspace, token, now = new Date()) {
  if (!/^[a-f0-9]{64}$/.test(token || '')) return null;
  const session = (workspace.sessions || []).find(s => s.tokenHash === hash(token) && s.expires > now.getTime());
  if (!session) return null;
  if (session.actor.role === 'barber' && !(workspace.accounts || []).some(a => a.barberId === session.actor.barberId && a.active)) return null;
  return session.actor;
}
export function logout(workspace, token) { workspace.sessions = (workspace.sessions || []).filter(s => s.tokenHash !== hash(token)); }
export function saveAccount(workspace, data) {
  const username = text(data.username, 'Usuário', 3, 40).toLowerCase();
  if (!/^[a-z0-9._-]+$/.test(username)) throw new AgendaError('Use letras, números, ponto, traço ou sublinhado no usuário.');
  if ((workspace.accounts || []).some(a => a.username === username)) throw new AgendaError('Este usuário já existe.', 409);
  const barber = workspace.barbers.find(b => b.id === data.barberId && b.active);
  if (!barber) throw new AgendaError('Escolha um barbeiro ativo.');
  if (typeof data.password !== 'string' || data.password.length < 12 || data.password.length > 128) throw new AgendaError('A senha deve ter de 12 a 128 caracteres.');
  const account = { username, name:barber.name, barberId:barber.id, passwordHash:passwordHash(data.password), active:true };
  workspace.accounts ||= []; workspace.accounts.push(account);
  return { username, name:account.name, barberId:account.barberId, active:true };
}
export function listAccounts(workspace) { return (workspace.accounts || []).map(({ username, name, barberId, active }) => ({ username, name, barberId, active })); }
