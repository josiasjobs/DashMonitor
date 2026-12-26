// Junta os motivos de recargas do estado que chegam quase juntas (lógica pura, sem DOM). Motivos diferentes viram
// "tudo": sem isso, um "eventos" logo após um "config" faria as telas ignorarem a mudança de cadastro.
export const combinarMotivos = (pendente, novo) => (!pendente || pendente === novo ? novo : 'tudo');
