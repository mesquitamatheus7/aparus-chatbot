import { createApp } from './application.js';
import { readConfig, createStore } from './lib/store.js';

// O gerenciador da hospedagem pode importar o arquivo de entrada em vez de
// executar "node server.js". Por isso, iniciar também quando for importado.
const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT inválida.');

export const startup = (async () => {
  const config = readConfig(); const store = await createStore(config);
  const server = createApp({ store, config });
  server.on('error', error => { console.error('Falha ao iniciar:', error.code || error.name); process.exitCode = 1; });
  server.listen(port, '0.0.0.0', () => console.log(`Aparu’s: agenda iniciada na porta ${port}, modo ${config.mode}. WhatsApp desconectado.`));
  return server;
})();
startup.catch(error => { console.error('Falha na configuração:', error.code || error.message); process.exitCode = 1; });
export default startup;
