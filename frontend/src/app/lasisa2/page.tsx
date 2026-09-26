import type { Metadata } from 'next';
import { Fredoka, Nunito_Sans } from 'next/font/google';
import styles from './page.module.css';

const display = Fredoka({ subsets: ['latin'], weight: ['500', '600', '700'] });
const body = Nunito_Sans({ subsets: ['latin'], weight: ['500', '600', '700'] });

export const metadata: Metadata = {
  title: 'Hola Lasisa2',
  description: 'Una pequeña bienvenida llena de gatos.',
};

function Cat({ color, label }: { color: 'peach' | 'cream'; label: string }) {
  return (
    <svg className={`${styles.cat} ${styles[color]}`} viewBox="0 0 260 250" role="img" aria-label={label}>
      <path className={styles.tail} d="M185 180c43 9 63-21 47-42-11-15-29-10-31 3" fill="none" stroke="var(--fur-dark)" strokeWidth="19" strokeLinecap="round" />
      <ellipse cx="130" cy="179" rx="78" ry="61" fill="var(--fur)" />
      <ellipse cx="130" cy="190" rx="45" ry="37" fill="var(--fur-light)" />
      <path d="M67 86 70 24l48 37M193 86l-3-62-48 37" fill="var(--fur)" stroke="var(--fur-dark)" strokeWidth="5" strokeLinejoin="round" />
      <path d="m79 69 1-27 20 23m81 4-1-27-20 23" fill="var(--ear)" />
      <circle cx="130" cy="109" r="72" fill="var(--fur)" stroke="var(--fur-dark)" strokeWidth="5" />
      <ellipse cx="95" cy="111" rx="10" ry="13" fill="var(--ink)" />
      <ellipse cx="165" cy="111" rx="10" ry="13" fill="var(--ink)" />
      <g className={styles.blink} stroke="var(--ink)" strokeWidth="5" strokeLinecap="round">
        <path d="M84 111h22M154 111h22" />
      </g>
      <path d="m124 134 6 6 6-6Z" fill="var(--nose)" />
      <path d="M130 140v7m0 0c-6 9-15 9-20 2m20-2c6 9 15 9 20 2" fill="none" stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" />
      <g fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeLinecap="round">
        <path d="m93 143-28-6m28 13-29 3m103-10 28-6m-28 13 29 3" />
      </g>
      <circle cx="78" cy="133" r="9" fill="var(--cheek)" opacity=".65" />
      <circle cx="182" cy="133" r="9" fill="var(--cheek)" opacity=".65" />
      <ellipse cx="93" cy="225" rx="25" ry="14" fill="var(--fur)" stroke="var(--fur-dark)" strokeWidth="4" />
      <ellipse cx="167" cy="225" rx="25" ry="14" fill="var(--fur)" stroke="var(--fur-dark)" strokeWidth="4" />
    </svg>
  );
}

export default function Lasisa2Page() {
  return (
    <main className={`${styles.page} ${body.className}`}>
      <div className={styles.grain} aria-hidden="true" />
      <span className={styles.sparkleOne} aria-hidden="true">✦</span>
      <span className={styles.sparkleTwo} aria-hidden="true">✦</span>
      <span className={styles.sparkleThree} aria-hidden="true">✦</span>

      <section className={styles.card} aria-labelledby="greeting">
        <p className={styles.eyebrow}>UN RINCÓN FELINO PARA TI</p>
        <h1 id="greeting" className={`${styles.title} ${display.className}`}>Hola <span>Lasisa2</span><span className={styles.period}>.</span></h1>
        <p className={styles.subtitle}>Llegaste justo a tiempo: los gatos estaban esperando para saludarte.</p>

        <div className={styles.scene} aria-label="Dos gatos animados dándote la bienvenida">
          <div className={styles.catLeft}><Cat color="peach" label="Gato naranja moviendo la cola" /></div>
          <div className={styles.yarn} aria-hidden="true"><span /></div>
          <div className={styles.catRight}><Cat color="cream" label="Gato crema parpadeando" /></div>
          <div className={styles.floor} aria-hidden="true" />
        </div>

        <p className={styles.signoff}>Miau, miau <span aria-hidden="true">♡</span></p>
      </section>
    </main>
  );
}
