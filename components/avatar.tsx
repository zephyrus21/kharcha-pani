// Photo when there is one, otherwise the first letter of the name.
// Server-safe: no hooks, no "use client".
export function Avatar({
  name,
  image,
  size,
}: {
  name: string;
  image: string | null;
  size: "sm" | "lg";
}) {
  const box = size === "lg" ? "size-16 text-2xl" : "size-9 text-sm";
  if (image)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- user photo; no-referrer keeps the app URL out of the request
      <img src={image} alt="" referrerPolicy="no-referrer" className={`${box} shrink-0 rounded-full object-cover`} />
    );
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-full bg-chip font-bold text-ink ${box}`}
    >
      {initial}
    </span>
  );
}
