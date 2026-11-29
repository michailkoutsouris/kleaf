import { useState } from "react";

/**
 * The page's calm landscape, top-left in the page panel behind its title
 * (`.korvin-page-image`). The picture is `public/page-images/<slug>.jpg`
 * (the slug comes from `pageImageSlug`, lib/navigation.ts); it stays invisible until it has loaded, so a page whose
 * picture is missing shows nothing in its place. Decorative: no alt text.
 * Key it on the slug so a new page starts hidden again.
 */
export function PageImage({ slug }: { slug: string }) {
  const [shown, setShown] = useState(false);

  return (
    <img
      src={`/page-images/${slug}.jpg`}
      alt=""
      aria-hidden="true"
      draggable={false}
      data-page-image={slug}
      data-shown={shown ? "" : undefined}
      className="korvin-page-image"
      onLoad={() => setShown(true)}
      onError={() => setShown(false)}
    />
  );
}
