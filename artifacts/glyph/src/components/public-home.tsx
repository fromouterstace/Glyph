import { useState, type CSSProperties } from 'react';
import { Link } from 'wouter';
import { GlyphMark } from '@/components/bits';
import './public-home.css';

const CONTENT = 'mx-auto w-full max-w-[1280px] px-[clamp(20px,5vw,64px)]';
const TEXT_LINK =
  'inline-flex min-h-11 min-w-11 items-center justify-end underline underline-offset-4';
const BUTTON =
  'inline-flex h-14 items-center rounded-[3px] px-7 text-base font-semibold text-white';
/** Focus outline colour for controls on paper or red. */
const focusColor = (color: string) => ({ '--focus': color }) as CSSProperties;

const EVENTS = [
  { label: 'Sent', time: 'Tuesday, 9:14 AM' },
  { label: 'Opened', time: 'Tuesday, 9:42 AM' },
  { label: 'Opened again', time: 'Wednesday, 8:05 AM' },
];

function ExampleEmail() {
  const [current, setCurrent] = useState(1);
  const [announcement, setAnnouncement] = useState('');
  const event = EVENTS[current];
  const showNext = () => {
    const next = (current + 1) % EVENTS.length;
    setCurrent(next);
    setAnnouncement(`${EVENTS[next].label}, ${EVENTS[next].time}`);
  };
  return (
    <div className="min-w-0">
      <div className="relative mr-7 rounded-[6px] bg-[#F6F5F0] px-[clamp(20px,3vw,32px)] pt-8 pb-[148px] text-base text-[#1A262D]">
        <p className="text-lg font-bold">Proposal for the spring launch</p>
        <p className="text-[15px] text-[#56636A]">To Priya Nair</p>
        <hr className="my-5 border-[#CFD0CA]" />
        <div className="space-y-4">
          <p>Hi Priya,</p>
          <p>
            The proposal is attached, with both timelines we talked about. The
            second one gets you live two weeks sooner.
          </p>
          <p>Which would you like to go with?</p>
        </div>
        <button
          type="button"
          onClick={showNext}
          aria-label={`${event.label}, ${event.time}. Show the next moment`}
          className="absolute -right-7 -bottom-7 flex size-[156px] cursor-pointer flex-col items-start justify-end bg-[#D23A1C] p-3.5 text-left text-white focus-visible:!-outline-offset-8"
          style={focusColor('#fff')}
        >
          <span className="text-[21px] leading-tight font-bold">
            {event.label}
          </span>
          <span className="text-[13px] leading-snug">{event.time}</span>
        </button>
      </div>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <ol className="mt-14 grid grid-cols-3 gap-2 text-[14px] text-[#CBD2D3]">
        {EVENTS.map((step, index) => (
          <li key={step.label}>
            <span
              aria-hidden
              className={`mb-2 block h-2.5 ${index <= current ? 'bg-[#E03E20]' : 'bg-[#3A4951]'}`}
            />
            {step.label}
          </li>
        ))}
      </ol>
      <p className="mt-4 text-[14px] text-[#AEB8BB]">
        Example email. Press the red pixel to see what comes next.
      </p>
    </div>
  );
}

function Header() {
  return (
    <header className="bg-[#1A262D] text-[#F6F5F0]">
      <div
        className={`${CONTENT} flex items-center justify-between gap-4 py-5`}
      >
        <Link
          href="/"
          className="inline-flex min-h-11 items-center gap-2.5"
          data-testid="link-home-logo"
        >
          <GlyphMark className="[&>span:last-child]:bg-[#E03E20]" />
          <span className="text-2xl font-bold">glyph</span>
        </Link>
        <Link href="/sign-in" className={`${TEXT_LINK} font-semibold`}>
          Sign in
        </Link>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <div className="bg-[#1A262D] text-[#F6F5F0]">
      <section
        className={`${CONTENT} grid items-center gap-14 pt-10 pb-20 lg:grid-cols-2`}
      >
        <div className="min-w-0">
          <h1 className="text-[clamp(46px,6.1vw,88px)]">
            Know what happens after you send.
          </h1>
          <p className="mt-7 max-w-[30em] text-xl text-[#CBD2D3]">
            Glyph puts one pixel in the email you send from Gmail. When the
            email is opened, the pixel tells you.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link href="/sign-up" className={`${BUTTON} bg-[#D23A1C]`}>
              Create account
            </Link>
            <span className="text-[15px] text-[#AEB8BB]">
              Use Google or your email address.
            </span>
          </div>
        </div>
        <ExampleEmail />
      </section>
    </div>
  );
}

const DAYS = [
  { day: 'Tue', opened: [9] },
  { day: 'Wed', opened: [8, 14] },
  { day: 'Thu', opened: [14] },
  { day: 'Fri', opened: [10, 11] },
];
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const AXIS = [
  ['12 AM', 'col-start-2'],
  ['6 AM', 'col-start-8'],
  ['Noon', 'col-start-14'],
  ['6 PM', 'col-start-20'],
];
const ROW =
  'grid grid-cols-[44px_repeat(24,minmax(0,1fr))] gap-x-[clamp(2px,0.6vw,8px)]';
const DESCRIPTION =
  'Example open history for one email. Opened Tuesday at 9 AM; Wednesday at 8 AM and 2 PM; Thursday at 2 PM; Friday at 10 AM and 11 AM.';

function OpenHistory() {
  return (
    <section className={`${CONTENT} py-20`}>
      <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-6">
        <h2 className="max-w-[13em] flex-[1_1_420px] text-[clamp(36px,4.4vw,60px)]">
          The smallest thing in your email tells you the most.
        </h2>
        <p className="flex-[0_1_380px] text-[#47545B]">
          One open says it arrived. A few opens over a few days say it is still
          on someone’s mind, and that may be the time to follow up.
        </p>
      </div>
      <div role="img" aria-label={DESCRIPTION} className="mt-12">
        <div className="space-y-[clamp(2px,0.6vw,8px)]">
          {DAYS.map(({ day, opened }) => (
            <div key={day} className={`${ROW} items-center`}>
              <span className="text-[14px] font-semibold">{day}</span>
              {HOURS.map((hour) => (
                <span
                  key={hour}
                  data-opened={opened.includes(hour) || undefined}
                  className={`aspect-square ${opened.includes(hour) ? 'bg-[#D23A1C]' : 'bg-[#E2E1DA]'}`}
                />
              ))}
            </div>
          ))}
        </div>
        <div className={`${ROW} mt-3 text-[13px] text-[#56636A]`}>
          {AXIS.map(([label, column]) => (
            <span
              key={label}
              className={`${column} col-span-5 row-start-1 whitespace-nowrap`}
            >
              {label}
            </span>
          ))}
        </div>
      </div>
      <p className="mt-5 text-[15px] text-[#56636A]">
        Example: one email, four days. Each square is an hour, and red means it
        was opened.
      </p>
    </section>
  );
}

const STEPS = [
  [
    'First, create your account',
    'Sign in with Google or your email address. This doesn’t connect your Gmail or Calendar.',
  ],
  [
    'Then connect Gmail',
    'It’s a separate step, with instructions waiting for you after you sign in. Calendar is separate too.',
  ],
  ['Send, and see what happens', 'Your tracked messages show up in Glyph.'],
];

function GettingStarted() {
  return (
    <section className="border-t border-[#CFD0CA]">
      <div className={`${CONTENT} grid gap-10 py-20 md:grid-cols-[2fr_3fr]`}>
        <h2 className="max-w-[9em] text-[clamp(32px,3.4vw,46px)]">
          You decide when Gmail gets connected.
        </h2>
        <ol className="list-none space-y-9">
          {STEPS.map(([title, body]) => (
            <li key={title}>
              <h3 className="text-[22px]">{title}</h3>
              <p className="mt-2 text-[#47545B]">{body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function PublicHome() {
  return (
    <div className="public-home min-h-[100dvh] bg-[#F6F5F0] text-[#1A262D]">
      <Header />
      <main>
        <Hero />
        <div style={focusColor('#1A262D')}>
          <OpenHistory />
          <GettingStarted />
          <section className="bg-[#D23A1C] text-white">
            <div
              className={`${CONTENT} flex flex-wrap items-center justify-between gap-8 py-20`}
            >
              <h2 className="max-w-[11em] text-[clamp(38px,5vw,68px)]">
                Your next email could tell you more.
              </h2>
              <Link
                href="/sign-up"
                className={`${BUTTON} bg-[#1A262D]`}
                style={focusColor('#fff')}
              >
                Create account
              </Link>
            </div>
          </section>
        </div>
      </main>
      <footer className="bg-[#1A262D] text-[#CBD2D3]">
        <div
          className={`${CONTENT} flex flex-wrap items-center justify-between gap-4 py-7 text-[15px]`}
        >
          <p>Glyph, engagement signals for Gmail</p>
          <Link href="/sign-in" className={TEXT_LINK}>
            Sign in
          </Link>
        </div>
      </footer>
    </div>
  );
}
