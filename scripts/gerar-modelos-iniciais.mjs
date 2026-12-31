/** Copia src/lib/modulos/modelos-iniciais.js para supabase/schema.sql, entre as marcas $modelos$. */
import { readFileSync, writeFileSync } from 'node:fs';
import { ESPECIALIDADES_INICIAIS, MODELOS_INICIAIS, TIPOS_INICIAIS } from '../src/lib/modulos/modelos-iniciais.js';

const arquivo = new URL('../supabase/schema.sql', import.meta.url);
const linhas = (itens) => itens.map((i) => JSON.stringify(i)).join(',\n');
const json = `{"especialidades":[\n${linhas(ESPECIALIDADES_INICIAIS)}],\n"tipos":[\n${linhas(TIPOS_INICIAIS)}],\n"modelos":[\n${linhas(MODELOS_INICIAIS)}]}`;
const partes = readFileSync(arquivo, 'utf8').split('$modelos$');
if (partes.length !== 3) throw new Error('Marcas $modelos$ não encontradas em schema.sql.');
writeFileSync(arquivo, [partes[0], json, partes[2]].join('$modelos$'));
