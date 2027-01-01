/** Links to the old site, such as index.php?pokaz,one,78, keep working. */
export const onRequest: PagesFunction = ({ request }) => {
  const url = new URL(request.url)
  const [a, b, c] = decodeURIComponent(url.search.slice(1)).split(',')
  const id = (s: string | undefined) => /^\d{1,9}$/.test(s ?? '')
  const target =
    a === 'pokaz' && b === 'one' && id(c) ? `/people/${c}`
      : a === 'tree' && id(b) ? `/people/${b}/ancestors`
        : a === 'rocznik' && id(b) ? `/years/${b}`
          : a === 'zdjgru1' && id(b) ? `/photos/${b}`
            : '/'
  return Response.redirect(new URL(target, url.origin).href, 301)
}
