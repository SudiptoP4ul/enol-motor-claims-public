import { useState } from "react";

/** Google profile photo, or the person's initials if there is no photo. */
export function Avatar({ name, url, size = 40 }: { name?: string | null; url?: string | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  const initials = (name ?? "?")
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const style = { width: size, height: size, fontSize: size * 0.4 };

  if (url && !failed) {
    // Google photos refuse requests that carry a referrer header.
    return (
      <img className="avatar" src={url} alt="" style={style} referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    );
  }
  return (
    <span className="avatar avatar-initials" style={style} aria-hidden="true">
      {initials}
    </span>
  );
}
