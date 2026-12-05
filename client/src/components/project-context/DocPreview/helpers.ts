/** Only absolute http(s) URLs may become links in the doc preview. */
const HTTP_URL = /^https?:\/\//i;

export function isHttpUrl(url: string | undefined | null): url is string {
  return !!url && HTTP_URL.test(url);
}

/** react-markdown `urlTransform`: keep http(s) URLs, blank out everything else. */
export function previewUrlTransform(url: string): string {
  return isHttpUrl(url) ? url : "";
}
