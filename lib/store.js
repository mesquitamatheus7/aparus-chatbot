import { emptyWorkspace, AgendaError } from './agenda.js';

export class DemoStore {
  constructor({ maxWorkspaces = 200, ttl = 86400000 } = {}) { this.entries = new Map(); this.max = maxWorkspaces; this.ttl = ttl; }
  entry(key) {
    const now = Date.now();
    for (const [id,e] of this.entries) if (e.expires < now) this.entries.delete(id);
    if (!this.entries.has(key)) {
      if (this.entries.size >= this.max) throw new AgendaError('Muitas demonstrações abertas. Tente novamente mais tarde.', 503);
      this.entries.set(key, { data:emptyWorkspace(true), expires:now + this.ttl });
    }
    const entry = this.entries.get(key); entry.expires = now + this.ttl; return entry;
  }
  async read(key) { return structuredClone(this.entry(key).data); }
  async transact(key, change) {
    const entry = this.entry(key); const next = structuredClone(entry.data);
    const result = change(next);
    if (result?.then) throw new Error('A alteração deve ser síncrona.');
    next.revision++; entry.data = next; return structuredClone(result);
  }
  async reset(key) { this.entry(key).data = emptyWorkspace(true); }
  async close() {}
}

export class MysqlStore {
  constructor(pool) { this.pool = pool; }
  async initialize() {
    await this.pool.query('CREATE TABLE IF NOT EXISTS aparus_workspace (id VARCHAR(64) PRIMARY KEY, data MEDIUMTEXT NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
    await this.pool.execute('INSERT IGNORE INTO aparus_workspace (id, data) VALUES (?, ?)', ['main', JSON.stringify(emptyWorkspace(false))]);
  }
  async read() {
    const [rows] = await this.pool.execute('SELECT data FROM aparus_workspace WHERE id = ?', ['main']);
    if (!rows.length) throw new Error('Agenda não inicializada.');
    return JSON.parse(rows[0].data);
  }
  async transact(key, change) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      // A linha única serializa a reserva entre processos da hospedagem.
      const [rows] = await connection.execute('SELECT data FROM aparus_workspace WHERE id = ? FOR UPDATE', ['main']);
      if (!rows.length) throw new Error('Agenda não inicializada.');
      const workspace = JSON.parse(rows[0].data);
      const result = change(workspace);
      if (result?.then) throw new Error('A alteração deve ser síncrona.');
      workspace.revision++;
      await connection.execute('UPDATE aparus_workspace SET data = ? WHERE id = ?', [JSON.stringify(workspace), 'main']);
      await connection.commit(); return structuredClone(result);
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }
  async close() { await this.pool.end(); }
}
export function readConfig(env = process.env) {
  const mode = env.APP_MODE || 'demo';
  if (!['demo','production'].includes(mode)) throw new Error('APP_MODE deve ser demo ou production.');
  if (mode === 'production') {
    if (!env.ADMIN_USER || !env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 16) throw new Error('Configure ADMIN_USER e ADMIN_PASSWORD com pelo menos 16 caracteres.');
    for (const key of ['DB_HOST','DB_USER','DB_PASSWORD','DB_NAME']) if (!env[key]) throw new Error(`Configure ${key} antes de ativar production.`);
  }
  return { mode, adminUser:env.ADMIN_USER || '', adminPassword:env.ADMIN_PASSWORD || '', database:{ host:env.DB_HOST, port:Number(env.DB_PORT || 3306), user:env.DB_USER, password:env.DB_PASSWORD, database:env.DB_NAME, connectionLimit:3, charset:'utf8mb4', waitForConnections:true, connectTimeout:10000 } };
}
export async function createStore(config) {
  if (config.mode === 'demo') return new DemoStore();
  const { default:mysql } = await import('mysql2/promise');
  const store = new MysqlStore(mysql.createPool(config.database));
  try { await store.initialize(); return store; }
  catch (error) { await store.close(); throw error; }
}
