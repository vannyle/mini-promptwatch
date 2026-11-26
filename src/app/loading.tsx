export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-6 p-4 md:p-8">
      <div className="skeleton h-7 w-48" />
      <div className="skeleton h-24 w-full" />
      <div className="space-y-2">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="skeleton h-9 w-full" />
        ))}
      </div>
    </div>
  );
}
