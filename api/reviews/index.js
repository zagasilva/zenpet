// GET /api/reviews
// Returns up to 3 five-star Google reviews of Zen Pet, in random order.
//
// The Google key lives only here, as the app setting GOOGLE_PLACES_API_KEY
// (Azure portal > Static Web App > Environment variables). It never reaches
// the browser. GOOGLE_PLACE_ID is optional: without it the place is looked up
// once by name with an IDs-only Text Search, which Google does not bill.
//
// Google's Places policies forbid caching review content, so the response is
// no-store and nothing but the place ID is kept between calls.

const QUERY = 'ZenPet Veterinária Penafiel';
const LANG = 'pt-PT';
const SHOW = 3;

let placeId = process.env.GOOGLE_PLACE_ID || null; // place IDs may be stored

async function findPlaceId(key) {
  const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': key,
      'X-Goog-FieldMask': 'places.id'
    },
    body: JSON.stringify({ textQuery: QUERY, languageCode: LANG, regionCode: 'PT' })
  });
  if (!r.ok) throw new Error('searchText ' + r.status);
  const j = await r.json();
  return j.places && j.places[0] && j.places[0].id;
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const k = Math.floor(Math.random() * (i + 1));
    [a[i], a[k]] = [a[k], a[i]];
  }
  return a;
}

module.exports = async function (context, req) {
  const send = (status, body) => {
    context.res = {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      body
    };
  };

  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) return send(503, { error: 'not configured' });

  try {
    if (!placeId) placeId = await findPlaceId(key);
    if (!placeId) return send(502, { error: 'place not found' });

    const r = await fetch(
      'https://places.googleapis.com/v1/places/' + encodeURIComponent(placeId) + (req && req.query && req.query.lang === 'none' ? '' : '?languageCode=' + LANG),
      {
        headers: {
          'X-Goog-Api-Key': key,
          'X-Goog-FieldMask': 'rating,userRatingCount,googleMapsUri,reviews'
        }
      }
    );
    if (!r.ok) {
      context.log.warn('Places details failed', r.status, await r.text());
      return send(502, { error: 'upstream ' + r.status });
    }
    const p = await r.json();

    const reviews = shuffle(
      (p.reviews || [])
        .filter((v) => v.rating === 5 && ((v.originalText && v.originalText.text) || (v.text && v.text.text)))
        .map((v) => {
          const t = v.originalText || v.text;
          const a = v.authorAttribution || {};
          return {
            text: t.text,
            lang: t.languageCode || null,
            author: a.displayName || 'Cliente Google',
            authorUri: a.uri || null,
            photo: a.photoUri || null,
            when: v.relativePublishTimeDescription || null,
            link: v.googleMapsUri || null
          };
        })
    ).slice(0, SHOW);

    send(200, {
      rating: p.rating || null,
      count: p.userRatingCount || null,
      mapsUri: p.googleMapsUri || null,
      returned: (p.reviews || []).length,
      reviews
    });
  } catch (e) {
    context.log.error(e);
    send(502, { error: 'failed' });
  }
};
