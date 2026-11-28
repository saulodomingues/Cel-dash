// Estados da impressora: rótulo, cor e se a tela "Impressora" deve estar na rotação.
export const STATES = {
  RUNNING: ['IMPRIMINDO', '#4ADE80'],
  PREPARE: ['PREPARANDO', '#8AB4F8'],
  SLICING: ['PREPARANDO', '#8AB4F8'],
  PAUSE: ['PAUSADA', '#F5A524'],
  FAILED: ['ERRO', '#F87171'],
  FINISH: ['CONCLUÍDA', '#4ADE80'],
  IDLE: ['PARADA', '#9AA0A6'],
};
export const DONE_SHOW_MS = 15 * 60_000; // "concluída" fica na rotação por 15 min

// Está imprimindo, ou terminou há pouco (mostra o resultado por um tempo).
export function printerActive(d, now = Date.now()) {
  if (!d?.configured || !d.state) return false;
  if (['RUNNING', 'PREPARE', 'SLICING', 'PAUSE'].includes(d.state)) return true;
  return ['FINISH', 'FAILED'].includes(d.state) && d.doneAt && now - d.doneAt < DONE_SHOW_MS;
}
