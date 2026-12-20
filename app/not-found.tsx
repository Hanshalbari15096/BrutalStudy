import Link from "next/link";

export default function NotFound() {
  return (
    <div className="min-h-screen bg-[#F5F9F2] flex items-center justify-center p-4">
      <div className="brutal-card max-w-md w-full p-6 text-center space-y-4 bg-white">
        <div className="inline-flex items-center justify-center rounded-full bg-[#E9F3E4] text-[#4D6943] font-mono text-xs font-semibold px-3 py-1">
          404
        </div>
        <h1 className="font-display text-xl font-bold tracking-tight text-[#1B251A]">
          Page not found
        </h1>
        <p className="text-sm text-[#667263]">
          The study workspace page you requested could not be found.
        </p>
        <Link
          href="/"
          className="brutal-btn inline-flex items-center justify-center bg-[#4D6943] hover:bg-[#405A37] text-white border-[#4D6943] px-4 py-2 text-xs"
        >
          Back to Workspace
        </Link>
      </div>
    </div>
  );
}
