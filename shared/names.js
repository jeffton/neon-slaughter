export const NAME_LENGTH = 16;

export function normalizeName(value) {
  return Array.from(value.replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/gu, ' ').trim()).slice(0, NAME_LENGTH).join('').trimEnd();
}

export function generateName() {
  const adjectives = ['Neon', 'Turbo', 'Lucky', 'Electric', 'Wild', 'Rapid', 'Cosmic', 'Pixel'];
  const nouns = ['Comet', 'Viper', 'Rivet', 'Spark', 'Echo', 'Nova', 'Bolt', 'Rogue'];
  return `${adjectives[Math.floor(Math.random() * adjectives.length)]} ${nouns[Math.floor(Math.random() * nouns.length)]}`;
}
