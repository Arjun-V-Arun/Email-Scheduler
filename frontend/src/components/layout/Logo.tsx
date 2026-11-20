export function Logo() {
  return (
    <div className="flex items-center gap-2">
      <img src="/favicon.svg" alt="" className="size-7" />
      <span className="text-[15px] font-semibold tracking-tight text-gray-900">
        ReachInbox <span className="font-normal text-gray-500">Scheduler</span>
      </span>
    </div>
  );
}
