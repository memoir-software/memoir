/** Notices that this process did not run for a while: system sleep, a paused
 * virtual machine or container, SIGSTOP. A suspension expires timers, cuts
 * connections and uses up elapsed-time budgets all at once, so whatever was in
 * flight fails in a shape nobody listed (provider-recovery.md, "A suspended
 * host"). The processor owns one monitor; the dispatcher and the runner ask it.
 *
 * Detection is a heartbeat on the clock Node's own timers run on, which keeps
 * counting while the process is frozen: a gap far above one tick means the
 * process was not running. That clock counts a stopped or frozen process on
 * every system and system sleep on macOS; it does not count Linux
 * suspend-to-RAM, where timers do not come due during the suspension either.
 * It is not the wall clock, so a clock that is set, or mocked in a test, is
 * never read as a suspension. A false positive (an event loop blocked for more
 * than the threshold) delays dispatch for the settle period and lets one
 * failed request that got no answer, already proven safe to resend, be resent. */
/** Whole epoch milliseconds on the monotonic clock: comparable with record
 * times, up to whatever the wall clock was corrected by since the process began. */
export const continuousNow=()=>Math.round(performance.timeOrigin+performance.now());
export interface SuspensionInterval {from:number;to:number;}
export interface HostSuspensionOptions {
  /** Epoch milliseconds on a clock that counts frozen time. Default: `continuousNow`. */
  now?:()=>number;
  /** Heartbeat period; `0` starts no timer (the owner calls `check()`). */
  tickMs?:number;
  /** A gap above this between two observations is a suspension. */
  thresholdMs?:number;
  /** How long the process must have run since the last suspension before a
   * new provider request starts, and how long after one a failed request is
   * still attributed to it (the network is still coming up). */
  settleMs?:number;
  /** Called once for each suspension recorded. */
  onSuspension?:(interval:SuspensionInterval)=>void;
}
export const SUSPENSION_TICK_MS=1000,SUSPENSION_THRESHOLD_MS=10000,SUSPENSION_SETTLE_MS=15000;
const RETAINED=1024;
export class HostSuspension {
  private readonly now:()=>number;
  private readonly thresholdMs:number;
  readonly settleMs:number;
  private last:number;
  private readonly intervals:SuspensionInterval[]=[];
  private readonly onSuspension?:(interval:SuspensionInterval)=>void;
  private timer?:ReturnType<typeof setInterval>;
  constructor(options:HostSuspensionOptions={}){
    this.now=options.now??continuousNow;this.thresholdMs=options.thresholdMs??SUSPENSION_THRESHOLD_MS;this.settleMs=options.settleMs??SUSPENSION_SETTLE_MS;
    this.last=this.now();this.onSuspension=options.onSuspension;
    const tick=options.tickMs??SUSPENSION_TICK_MS;
    if(tick>0){this.timer=setInterval(()=>this.check(),tick);this.timer.unref?.();}
  }
  /** This monitor's clock, for marking when work in flight began. */
  clock():number {return this.now();}
  /** Synchronous, so a failure handled at wake before the heartbeat's own
   * overdue tick still sees the suspension it follows. */
  check():void {
    const now=this.now();
    if(now-this.last>this.thresholdMs){
      const interval={from:this.last,to:now};
      this.intervals.push(interval);
      if(this.intervals.length>RETAINED)this.intervals.shift();
      try{this.onSuspension?.(interval);}catch{/* An observer cannot stop the observation. */}
    }
    // A clock stepped backwards restarts the observation without an interval.
    this.last=now;
  }
  /** Whether work in flight from `from` until now (or `to`), on this monitor's
   * clock, met a suspension: one lay inside that time, or ended no more than
   * the settle period before it began. */
  overlapped(from:number,to=this.now()):boolean {
    this.check();
    return this.intervals.some(i=>i.from<=to&&from<=i.to+this.settleMs);
  }
  /** Detected suspended time between two instants on this monitor's clock,
   * in whole milliseconds. */
  suspendedMs(from:number,to:number):number {
    this.check();
    return Math.round(this.intervals.reduce((sum,i)=>sum+Math.max(0,Math.min(i.to,to)-Math.max(i.from,from)),0));
  }
  /** The same since a recorded wall-clock time, given the wall clock's present
   * reading: the difference between the two clocks now is taken out, so a wall
   * clock that was corrected since the process began costs no credit. */
  suspendedSince(wallFrom:number,wallNow:number,wallTo=wallNow):number {
    const offset=wallNow-this.now();
    return this.suspendedMs(wallFrom-offset,wallTo-offset);
  }
  /** When the settle period after the last suspension ends, on this monitor's
   * clock, or null once the process has run that long. */
  settlingUntil():number|null {
    this.check();
    const last=this.intervals.at(-1);
    return last&&last.to+this.settleMs>this.now()?last.to+this.settleMs:null;
  }
  /** Milliseconds left of the settle period; 0 when none. */
  settleRemainingMs():number {const until=this.settlingUntil();return until===null?0:Math.max(1,until-this.now());}
  recorded():readonly SuspensionInterval[] {this.check();return [...this.intervals];}
  stop():void {if(this.timer)clearInterval(this.timer);this.timer=undefined;}
}
