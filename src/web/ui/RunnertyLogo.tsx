import { useId, type SVGProps } from 'react';

/**
 * The Runnerty mark (the hexagon), drawn inline so it stays sharp at any size
 * and needs no request. Gradient ids are prefixed per instance: two marks on
 * one page would otherwise share (and fight over) the same ids.
 */
export function RunnertyLogo(props: SVGProps<SVGSVGElement>) {
  const p = useId().replace(/:/g, '');
  return (
    <svg viewBox="29.5 16.8 139.8 161.6" xmlns="http://www.w3.org/2000/svg" {...props}>
      <linearGradient id={`${p}a`} gradientUnits="userSpaceOnUse" x1="75" x2="150" y1="34" y2="53">
        <stop offset="0" stopColor="#074f60" />
        <stop offset=".35" stopColor="#043e64" />
        <stop offset=".65" stopColor="#013264" />
        <stop offset="1" stopColor="#012f69" />
      </linearGradient>
      <linearGradient id={`${p}b`} gradientUnits="userSpaceOnUse" x1="85" x2="64" y1="34" y2="109">
        <stop offset="0" stopColor="#064966" />
        <stop offset=".32" stopColor="#0c4940" />
        <stop offset=".63" stopColor="#104727" />
        <stop offset="1" stopColor="#063204" />
      </linearGradient>
      <linearGradient id={`${p}c`} gradientUnits="userSpaceOnUse" x1="87" x2="156" y1="68" y2="51">
        <stop offset="0" stopColor="#35b791" />
        <stop offset=".25" stopColor="#148f96" />
        <stop offset=".6" stopColor="#068aaa" />
        <stop offset="1" stopColor="#0187b8" />
      </linearGradient>
      <linearGradient id={`${p}d`} gradientUnits="userSpaceOnUse" x1="126" x2="113" y1="68" y2="98">
        <stop offset="0" stopColor="#086b66" stopOpacity="0" />
        <stop offset="1" stopColor="#125535" />
      </linearGradient>
      <linearGradient id={`${p}e`} gradientUnits="userSpaceOnUse" x1="75" x2="43" y1="33" y2="132">
        <stop offset="0" stopColor="#0da8a7" />
        <stop offset=".21" stopColor="#2bbd7c" />
        <stop offset=".41" stopColor="#5ed66c" />
        <stop offset=".61" stopColor="#8ee74b" />
        <stop offset=".81" stopColor="#aff344" />
        <stop offset="1" stopColor="#c0fc4a" />
      </linearGradient>
      <linearGradient id={`${p}f`} gradientUnits="userSpaceOnUse" x1="118" x2="61" y1="71" y2="128">
        <stop offset="0" stopColor="#10a5aa" />
        <stop offset=".21" stopColor="#27b98a" />
        <stop offset=".33" stopColor="#38c47c" />
        <stop offset=".5" stopColor="#5dd665" />
        <stop offset=".68" stopColor="#8be55a" />
        <stop offset=".87" stopColor="#aff14c" />
        <stop offset="1" stopColor="#baf847" />
      </linearGradient>
      <linearGradient id={`${p}g`} gradientUnits="userSpaceOnUse" x1="107" x2="52" y1="96" y2="158">
        <stop offset="0" stopColor="#26a55f" />
        <stop offset=".31" stopColor="#3bb330" />
        <stop offset=".57" stopColor="#3eab09" />
        <stop offset=".79" stopColor="#349f01" />
        <stop offset="1" stopColor="#288901" />
      </linearGradient>
      <linearGradient id={`${p}h`} gradientUnits="userSpaceOnUse" x1="108" x2="117" y1="103" y2="154">
        <stop offset="0" stopColor="#06291d" />
        <stop offset=".3" stopColor="#0b4017" />
        <stop offset=".7" stopColor="#237b1a" />
        <stop offset="1" stopColor="#379e14" />
      </linearGradient>
      <linearGradient id={`${p}i`} gradientUnits="userSpaceOnUse" x1="118" x2="137" y1="96" y2="154">
        <stop offset="0" stopColor="#29ca99" />
        <stop offset=".29" stopColor="#44d68d" />
        <stop offset=".61" stopColor="#7ee59b" />
        <stop offset="1" stopColor="#a1ed8f" />
      </linearGradient>
      <linearGradient id={`${p}j`} gradientUnits="userSpaceOnUse" x1="119" x2="135" y1="124" y2="116">
        <stop offset="0" stopColor="#51e055" stopOpacity=".17" />
        <stop offset=".4" stopColor="#51e055" stopOpacity="0" />
        <stop offset="1" stopColor="#2ccebd" stopOpacity=".25" />
      </linearGradient>
      <path d="m99.4 16.8 69.9 40.4v80.6l-69.9 40.4-69.9-40.4v-80.6z" fill="#0b1c2d" />
      <path d="m75.4 33.4h79.4l19.4 18.9-48.5 9.4-54.5-9.4z" fill={`url(#${p}a)`} />
      <path d="m75.4 33.4 14.3 19-3.5 18.9-4.4 22.8-23.1 22z" fill={`url(#${p}b)`} />
      <path d="m89.7 52.3h84.5l-48 47.1-23.8-7.3 22.3-20.8h-38.6z" fill={`url(#${p}c)`} />
      <path d="m89.7 52.3h84.5l-48 47.1-23.8-7.3 22.3-20.8h-38.6z" fill={`url(#${p}d)`} />
      <path d="m102.4 92.1 32.2 62.2h-19.4l-15.1-30.1z" fill={`url(#${p}h)`} />
      <path d="m102.4 92.1 23.8 7.3 28.1 54.9h-19.7z" fill={`url(#${p}i)`} />
      <path d="m102.4 92.1 23.8 7.3 28.1 54.9h-19.7z" fill={`url(#${p}j)`} />
      <path d="m35.5 154.3 66.9-62.2-2.3 32.1-30.2 30.1z" fill={`url(#${p}g)`} />
      <path d="m75.4 33.4-16.1 81.6 4.7 5-28.5 34.3 20.2-101.9z" fill={`url(#${p}e)`} />
      <path d="m59.3 115 46.7-43.7h18.7l-89.2 83z" fill={`url(#${p}f)`} />

      <g fill="#fff">
        <path d="m89.7 52.3q42.3-1.75 84.5 0-42.2 1.75-84.5 0z" />
        <path d="m75.4 33.4q-6.3 41-16.1 81.6 6.2-41 16.1-81.6z" />
        <path d="m35.5 154.3q43.5-43 89.2-83-43.5 43-89.2 83z" />
        <path d="m102.4 92.1q17.8 30.2 32.2 62.2-17.8-30.2-32.2-62.2z" />
      </g>
    </svg>
  );
}
