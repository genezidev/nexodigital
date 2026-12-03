// Endereco de push vem do navegador e o SERVIDOR faz um POST nele: sem lista fechada isso seria uma porta para chamar qualquer
// endereco (SSRF). So os servicos de push dos navegadores, em https, sem porta nem usuario. O banco repete a mesma lista.
const HOSTS: readonly RegExp[] = [
  /^fcm\.googleapis\.com$/,
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^([a-z0-9-]+\.)+notify\.windows\.com$/,
];

export function isAllowedPushEndpoint(value: string): boolean {
  if (value.length < 20 || value.length > 1000 || /\s/.test(value)) return false;
  // O texto tem de comecar exatamente com "https://host/": assim o que o banco confere e o que sera chamado.
  const match = /^https:\/\/([a-z0-9.-]+)\//.exec(value);
  if (!match) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.port || url.username || url.password || url.hostname !== match[1]) return false;
  } catch {
    return false;
  }
  return HOSTS.some((host) => host.test(match[1]));
}
