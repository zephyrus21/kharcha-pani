import Link from "next/link";

export default function NotFound() {
  return (
    <main className="page flex flex-1 flex-col justify-center gap-6 px-5">
      <h1 className="px-1 text-xl font-bold">We couldn’t find that</h1>
      <Link
        href="/"
        className="btn"
      >
        Go to Home
      </Link>
    </main>
  );
}
