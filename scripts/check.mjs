import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const files = ['server.js','application.js'];
for (const dir of ['lib','public','test']) for (const file of readdirSync(dir)) if (file.endsWith('.js')) files.push(`${dir}/${file}`);
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check',file], {stdio:'inherit'});
  if(result.status!==0)process.exit(result.status||1);
}
console.log(`Sintaxe verificada em ${files.length} arquivos.`);
