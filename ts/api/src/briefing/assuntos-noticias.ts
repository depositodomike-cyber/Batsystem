// ----------------------------------------------------------------------
// Assuntos das "notícias do mundo" do Resumo Matinal. O usuário marca os ids
// (guardados no Perfil Pessoal, categoria `noticias`); aqui cada id vira uma
// busca no Google Notícias. Espelho dos ids/rótulos no cliente em
// ts/demo/src/services/api/briefing.ts (ASSUNTOS_NOTICIAS) — mudou aqui, mude lá.
// ----------------------------------------------------------------------

export const ASSUNTOS_NOTICIAS = [
  'economia',
  'politica',
  'esporte',
  'seguranca',
  'tecnologia',
  'saude',
  'cultura',
  'clima',
  'ciencia',
  'internacional',
  'negocios',
] as const;
export type AssuntoNoticia = (typeof ASSUNTOS_NOTICIAS)[number];

const ROTULOS: Record<AssuntoNoticia, { pt: string; en: string }> = {
  economia: { pt: 'Economia', en: 'Economy' },
  politica: { pt: 'Política', en: 'Politics' },
  esporte: { pt: 'Esporte', en: 'Sports' },
  seguranca: { pt: 'Segurança local', en: 'Local safety' },
  tecnologia: { pt: 'Tecnologia', en: 'Technology' },
  saude: { pt: 'Saúde', en: 'Health' },
  cultura: { pt: 'Cultura e entretenimento', en: 'Culture and entertainment' },
  clima: { pt: 'Clima e meio ambiente', en: 'Climate and environment' },
  ciencia: { pt: 'Ciência', en: 'Science' },
  internacional: { pt: 'Internacional', en: 'World' },
  negocios: { pt: 'Negócios e mercado', en: 'Business and markets' },
};

/** Consulta no Google Notícias (sintaxe de busca dele: OR, aspas). */
const CONSULTAS: Record<Exclude<AssuntoNoticia, 'seguranca'>, { pt: string; en: string }> = {
  economia: { pt: 'economia OR inflação OR juros OR PIB', en: 'economy OR inflation OR interest rates' },
  politica: { pt: 'política OR governo OR congresso', en: 'politics OR government OR congress' },
  esporte: { pt: 'esporte OR futebol', en: 'sports' },
  tecnologia: { pt: 'tecnologia OR "inteligência artificial"', en: 'technology OR "artificial intelligence"' },
  saude: { pt: 'saúde OR medicina', en: 'health OR medicine' },
  cultura: { pt: 'cultura OR cinema OR música OR entretenimento', en: 'culture OR movies OR music OR entertainment' },
  clima: { pt: '"meio ambiente" OR "mudanças climáticas" OR "clima extremo"', en: 'environment OR "climate change"' },
  ciencia: { pt: 'ciência OR pesquisa científica', en: 'science OR research' },
  internacional: { pt: 'internacional OR mundo', en: 'world news' },
  negocios: { pt: 'negócios OR empresas OR "mercado financeiro"', en: 'business OR markets OR companies' },
};

/**
 * Id especial: inclui também os interesses/objetivos do Perfil Pessoal nas
 * buscas (era o único critério antes da escolha de assuntos).
 */
export const ASSUNTO_INTERESSES = 'interesses';

export function ehAssuntoNoticia(v: string): v is AssuntoNoticia {
  return (ASSUNTOS_NOTICIAS as readonly string[]).includes(v);
}

export interface BuscaAssunto {
  /** Rótulo legível (vai para a IA e para o "tema" da notícia). */
  tema: string;
  consulta: string;
}

/**
 * Ids marcados → buscas. "Segurança local" precisa de cidade: sem ela, o
 * assunto é ignorado (e `semCidade` avisa a interface).
 */
export function buscasDosAssuntos(
  assuntos: string[],
  cidade: string,
  idioma: 'pt' | 'en',
): { buscas: BuscaAssunto[]; semCidade: boolean } {
  const ids = assuntos.filter(ehAssuntoNoticia).filter((a, i, arr) => arr.indexOf(a) === i);
  const buscas: BuscaAssunto[] = [];
  let semCidade = false;
  const c = cidade.replace(/["]/g, '').trim();
  for (const id of ids) {
    if (id === 'seguranca') {
      if (!c) {
        semCidade = true;
        continue;
      }
      buscas.push({
        tema: `${ROTULOS.seguranca[idioma]} (${c})`,
        consulta:
          idioma === 'en'
            ? `"${c}" (police OR crime OR safety)`
            : `"${c}" (segurança OR polícia OR crime OR assalto)`,
      });
      continue;
    }
    buscas.push({ tema: ROTULOS[id][idioma], consulta: CONSULTAS[id][idioma] });
  }
  return { buscas, semCidade };
}
