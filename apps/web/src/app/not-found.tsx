import Link from "next/link";

export default function NotFound() {
  return (
    <div className="page-header">
      <div>
        <h1>Page not found</h1>
        <p className="lede">This page does not exist. <Link href="/traces/">Browse the recorded traces</Link>.</p>
      </div>
    </div>
  );
}
