// Shown the moment a link is tapped, until the screen's data arrives.
export function LoadingScreen({ header = true }: { header?: boolean }) {
  return (
    <div className="flex flex-1 flex-col gap-4 px-5 pt-[46px] pb-30">
      <p role="status" className="sr-only">
        Loading…
      </p>
      {header && <div className="h-11" />}
      <div className="glass h-[262px] animate-pulse rounded-[34px]" />
      <div className="glass h-40 animate-pulse rounded-[34px]" />
    </div>
  );
}

export function LoadingSheet() {
  return (
    <div className="flex h-[26rem] flex-col gap-4">
      <p role="status" className="sr-only">
        Loading…
      </p>
      <div className="h-24 animate-pulse rounded-[28px] bg-chip" />
      <div className="flex-1 animate-pulse rounded-[28px] bg-chip" />
    </div>
  );
}
