export function localDateInSaoPaulo(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(now).filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function validateRequestedTime(date, time, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return 'Informe um dia e horário válidos.';
  const parsed = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return 'Informe uma data válida.';
  if (date < localDateInSaoPaulo(now)) return 'Escolha uma data de hoje em diante.';
  if (new Date(`${date}T${time}:00-03:00`) <= now) return 'Esse horário já passou. Escolha um horário futuro.';
  if (parsed.getUTCDay() === 0 || time < '09:00' || time >= '18:00') return 'Na bio, o funcionamento é de segunda a sábado, das 9h às 18h. Escolha um horário nesse período ou fale com a equipe.';
  if (!time.endsWith(':00')) return 'Escolha uma hora cheia, como 09:00 ou 10:00.';
  return '';
}
