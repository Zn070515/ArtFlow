import { useEffect, useState } from "react";

export interface PosterImageProps {
  readonly src?: string;
  readonly alt: string;
  readonly fallback?: string;
  readonly aspectRatio?: string;
}

export function PosterImage({
  src,
  alt,
  fallback,
  aspectRatio = "16 / 9",
}: PosterImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const showFallback = src === undefined || src === "" || failed;
  const decorative = alt === "";
  const fallbackText = fallback ?? alt.slice(0, 1);

  return (
    <div className="poster-image" style={{ aspectRatio }}>
      {showFallback ? (
        decorative ? (
          <div className="poster-image__fallback" aria-hidden="true">{fallbackText}</div>
        ) : (
          <div className="poster-image__fallback" role="img" aria-label={alt}>
            {fallbackText}
          </div>
        )
      ) : (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}
