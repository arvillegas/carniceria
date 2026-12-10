// Spanish voice normalization, spoken-number parsing, and fuzzy catalog matching for Suprema

export function normalizeText(str = '') {
  return String(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¿?¡!,.;:()"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const UNITS_MAP = {
  cero: 0,
  un: 1,
  uno: 1,
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
  dieciseis: 16,
  diecisiete: 17,
  dieciocho: 18,
  diecinueve: 19,
  veinte: 20,
  veintiuno: 21,
  veintiun: 21,
  veintidos: 22,
  veintitres: 23,
  veinticuatro: 24,
  veinticinco: 25,
  veintiseis: 26,
  veintisiete: 27,
  veintiocho: 28,
  veintinueve: 29,
};

const TENS_MAP = {
  treinta: 30,
  cuarenta: 40,
  cincuenta: 50,
  sesenta: 60,
  setenta: 70,
  ochenta: 80,
  noventa: 90,
};

const HUNDREDS_MAP = {
  cien: 100,
  ciento: 100,
  doscientos: 200,
  doscientas: 200,
  trescientos: 300,
  trescientas: 300,
  cuatrocientos: 400,
  cuatrocientas: 400,
  quinientos: 500,
  quinientas: 500,
  seiscientos: 600,
  seiscientas: 600,
  setecientos: 700,
  setecientas: 700,
  ochocientos: 800,
  ochocientas: 800,
  novecientos: 900,
  novecientas: 900,
};

/**
 * Converts Spanish spoken numbers in a string into digits so downstream extractors work reliably.
 * E.g. "dos kilos y medio" -> "2 kilos y medio", "ciento ochenta y cinco pesos" -> "185 pesos"
 */
export function spanishWordsToNumbers(text) {
  const tokens = normalizeText(text).split(' ');
  const out = [];
  let i = 0;

  while (i < tokens.length) {
    const t = tokens[i];

    // Check if token starts a Spanish number phrase
    if (
      t === 'mil' ||
      HUNDREDS_MAP[t] !== undefined ||
      TENS_MAP[t] !== undefined ||
      UNITS_MAP[t] !== undefined
    ) {
      let total = 0;
      let current = 0;
      let consumed = 0;
      let j = i;

      while (j < tokens.length) {
        const w = tokens[j];
        if (w === 'y' && j + 1 < tokens.length && (UNITS_MAP[tokens[j + 1]] !== undefined || TENS_MAP[tokens[j + 1]] !== undefined)) {
          j++;
          continue;
        }
        if (w === 'mil') {
          current = current === 0 ? 1000 : current * 1000;
          total += current;
          current = 0;
          consumed = j - i + 1;
          j++;
        } else if (HUNDREDS_MAP[w] !== undefined) {
          current += HUNDREDS_MAP[w];
          consumed = j - i + 1;
          j++;
        } else if (TENS_MAP[w] !== undefined) {
          current += TENS_MAP[w];
          consumed = j - i + 1;
          j++;
        } else if (UNITS_MAP[w] !== undefined) {
          current += UNITS_MAP[w];
          consumed = j - i + 1;
          j++;
        } else {
          break;
        }
      }

      if (consumed > 0) {
        out.push(String(total + current));
        i += consumed;
        continue;
      }
    }

    out.push(t);
    i++;
  }

  return out.join(' ');
}

/**
 * Extracts a numeric quantity (kg, grams converted to kg, fractions like medio / cuarto / tres cuartos, or pieces).
 * Returns { value: number | null, unitHint: 'kg' | 'g' | 'unit' | null, cleanedText: string }
 */
export function parseQuantityAndWeight(rawText) {
  let text = spanishWordsToNumbers(rawText);

  // Convert "1 punto 5" / "1 con 5" -> "1.5"
  text = text.replace(/(\d+)\s+punto\s+(\d+)/g, '$1.$2');

  // Check grams explicitly: e.g. "750 gramos" -> 0.75 kg
  const gramsMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:gramos?|grs?|g)\b/);
  if (gramsMatch) {
    const val = Number((parseFloat(gramsMatch[1]) / 1000).toFixed(3));
    return {
      value: val,
      unitHint: 'kg',
      cleanedText: text.replace(gramsMatch[0], ' ').replace(/\s+/g, ' ').trim(),
    };
  }

  // Compound fractions: "2 kilos y medio", "1 y medio", "2 kilos y cuarto", "1 kilo tres cuartos"
  const compoundHalf = text.match(/(\d+)\s*(?:kilos?|kilogramos?|kg)?\s*(?:y|con)\s*medio(?:\s*kilo)?\b/);
  if (compoundHalf) {
    return {
      value: Number(compoundHalf[1]) + 0.5,
      unitHint: 'kg',
      cleanedText: text.replace(compoundHalf[0], ' ').replace(/\s+/g, ' ').trim(),
    };
  }

  const compoundQuarter = text.match(/(\d+)\s*(?:kilos?|kilogramos?|kg)?\s*(?:y|con)\s*(?:un\s+)?cuarto(?:\s*kilo)?\b/);
  if (compoundQuarter) {
    return {
      value: Number(compoundQuarter[1]) + 0.25,
      unitHint: 'kg',
      cleanedText: text.replace(compoundQuarter[0], ' ').replace(/\s+/g, ' ').trim(),
    };
  }

  const compoundThreeQ = text.match(/(\d+)\s*(?:kilos?|kilogramos?|kg)?\s*(?:y|con)?\s*3\s*cuartos?\b/);
  if (compoundThreeQ) {
    return {
      value: Number(compoundThreeQ[1]) + 0.75,
      unitHint: 'kg',
      cleanedText: text.replace(compoundThreeQ[0], ' ').replace(/\s+/g, ' ').trim(),
    };
  }

  // Standalone fractions
  if (/\b(?:3|tres)\s*cuartos?(?:\s+de\s+kilo)?\b/.test(text)) {
    return {
      value: 0.75,
      unitHint: 'kg',
      cleanedText: text.replace(/\b(?:3|tres)\s*cuartos?(?:\s+de\s+kilo)?\b/, ' ').replace(/\s+/g, ' ').trim(),
    };
  }
  if (/\b(?:1\s+|un\s+)?cuarto(?:\s+de\s+kilo)?\b/.test(text)) {
    return {
      value: 0.25,
      unitHint: 'kg',
      cleanedText: text.replace(/\b(?:1\s+|un\s+)?cuarto(?:\s+de\s+kilo)?\b/, ' ').replace(/\s+/g, ' ').trim(),
    };
  }
  if (/\b(?:medio|media)\s*(?:kilo|kilogramo|kg)?\b/.test(text)) {
    return {
      value: 0.5,
      unitHint: 'kg',
      cleanedText: text.replace(/\b(?:medio|media)\s*(?:kilo|kilogramo|kg)?\b/, ' ').replace(/\s+/g, ' ').trim(),
    };
  }

  // Standard number with optional unit ("peso 2.5", "2 kilos", "3 piezas", "4 bolsas", "cantidad 10")
  const explicitMatch = text.match(
    /(?:peso\s*(?:de\s*)?|cantidad\s*(?:de\s*)?)?(\d+(?:\.\d+)?)\s*(kilos?|kilogramos?|kg|piezas?|pzas?|paquetes?|bolsas?|unidades?)?/
  );
  if (explicitMatch && explicitMatch[1]) {
    const val = parseFloat(explicitMatch[1]);
    const unitWord = explicitMatch[2] || '';
    const unitHint = /kilo|kg/.test(unitWord) ? 'kg' : unitWord ? 'unit' : null;
    return {
      value: val,
      unitHint,
      cleanedText: text.replace(explicitMatch[0], ' ').replace(/\s+/g, ' ').trim(),
    };
  }

  return { value: null, unitHint: null, cleanedText: text };
}

/**
 * Extracts a currency/price number from phrases like "precio 320", "precio de venta 295.50", "pago con 500 pesos"
 */
export function parseMoneyAmount(rawText) {
  let text = spanishWordsToNumbers(rawText);
  text = text.replace(/(\d+)\s+(?:punto|con)\s+(\d+)/g, '$1.$2');
  const match = text.match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const val = parseFloat(match[1]);
  return isNaN(val) ? null : val;
}

/**
 * Levenshtein distance for fuzzy product matching against STT typos (e.g. "ribai" -> "rib eye")
 */
function levenshtein(a, b) {
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const matrix = Array.from({ length: b.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      matrix[i][j] =
        b[i - 1] === a[j - 1]
          ? matrix[i - 1][j - 1]
          : Math.min(matrix[i - 1][j - 1] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j] + 1);
    }
  }
  return matrix[b.length][a.length];
}

const STOP_WORDS = new Set([
  'suprema',
  'sprema',
  'supremo',
  'torito',
  'agregar',
  'agrega',
  'anadir',
  'anade',
  'poner',
  'pon',
  'producto',
  'productos',
  'actualizar',
  'actualiza',
  'inventario',
  'peso',
  'cantidad',
  'kilo',
  'kilos',
  'kilogramo',
  'kilogramos',
  'gramo',
  'gramos',
  'pieza',
  'piezas',
  'bolsa',
  'bolsas',
  'paquete',
  'paquetes',
  'precio',
  'venta',
  'costo',
  'pesos',
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'un',
  'una',
  'por',
  'favor',
  'al',
  'carrito',
  'quitar',
  'eliminar',
  'borra',
  'borrar',
  'consultar',
  'cuanto',
  'hay',
  'tengo',
  'stock',
  'entrada',
  'salida',
  'merma',
  'fijar',
  'ajuste',
  'ajustar',
  'sumar',
  'restar',
  'con',
  'a',
  'en',
  'y',
]);

/**
 * Finds the best matching item (product or customer) from a list by spoken phrase.
 */
export function findBestMatch(query, items, nameKey = 'name') {
  const normQuery = normalizeText(query);
  if (!normQuery || !items?.length) return null;

  const queryTokens = normQuery.split(' ').filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  if (queryTokens.length === 0) return null;

  const cleanQueryPhrase = queryTokens.join(' ');
  let best = null;
  let bestScore = 0;

  for (const item of items) {
    const normName = normalizeText(item[nameKey] || '');
    const normSku = normalizeText(item.sku || '');
    const nameTokens = normName.split(' ').filter((t) => t.length >= 2);

    let score = 0;

    // Exact or direct substring match
    if (normName === cleanQueryPhrase || normSku === cleanQueryPhrase) {
      score += 120;
    } else if (normName.includes(cleanQueryPhrase)) {
      score += 85 + (cleanQueryPhrase.length / Math.max(1, normName.length)) * 20;
    } else if (cleanQueryPhrase.includes(normName)) {
      score += 75;
    }

    // Token-by-token overlap + fuzzy phonetic tolerance
    let matchedTokens = 0;
    for (const qt of queryTokens) {
      let tokenBest = 0;
      for (const nt of nameTokens) {
        if (nt === qt) {
          tokenBest = Math.max(tokenBest, 35);
        } else if (nt.startsWith(qt) || qt.startsWith(nt)) {
          tokenBest = Math.max(tokenBest, 26);
        } else if (qt.length >= 4 && nt.length >= 4) {
          const dist = levenshtein(qt, nt);
          if (dist <= 1) tokenBest = Math.max(tokenBest, 24);
          else if (dist === 2 && nt.length >= 6) tokenBest = Math.max(tokenBest, 15);
        }
      }
      if (tokenBest > 0) {
        matchedTokens++;
        score += tokenBest;
      }
    }

    // Bonus for matching a high ratio of spoken tokens
    if (matchedTokens > 0) {
      score += (matchedTokens / queryTokens.length) * 20;
    }

    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  return bestScore >= 24 ? { item: best, score: bestScore } : null;
}

/**
 * Checks if phrase starts with or contains wake word ("suprema", "torito", phonetic variants)
 */
export function stripWakeWord(rawText) {
  const norm = normalizeText(rawText);
  const wakeRegex = /\b(?:la\s+)?(?:suprema|supremo|sprema|su\s+prema|torito|toro)\b/;
  const match = norm.match(wakeRegex);
  if (!match) return { hasWakeWord: false, commandText: norm };
  const idx = match.index + match[0].length;
  return {
    hasWakeWord: true,
    commandText: norm.slice(idx).trim(),
  };
}
