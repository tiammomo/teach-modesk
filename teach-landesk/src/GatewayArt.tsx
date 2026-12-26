export function GatewayArt() {
  return (
    <svg className="hardware" viewBox="0 0 310 190" aria-hidden="true">
      <defs>
        <linearGradient id="slab" x2=".8" y2="1">
          <stop stopColor="#f4fbff" />
          <stop offset=".55" stopColor="#eaf1ff" />
          <stop offset="1" stopColor="#a6bbec" />
        </linearGradient>
        <linearGradient id="bodywall">
          <stop stopColor="#acbfe6" />
          <stop offset=".15" stopColor="#e5efff" />
          <stop offset=".32" stopColor="#fff" />
          <stop offset=".56" stopColor="#f5f8ff" />
          <stop offset=".75" stopColor="#a9bfe9" />
          <stop offset="1" stopColor="#758dcb" />
        </linearGradient>
        <linearGradient id="lid" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#f0f8ff" />
          <stop offset="1" stopColor="#c7d8f8" />
        </linearGradient>
        <linearGradient id="rim">
          <stop stopColor="#4a73ff" />
          <stop offset=".5" stopColor="#727aff" />
          <stop offset=".8" stopColor="#409fff" />
          <stop offset="1" stopColor="#1b4ddc" />
        </linearGradient>
        <pattern id="mesh" width="3" height="3" patternUnits="userSpaceOnUse">
          <circle cx=".8" cy="1" r=".85" fill="#869bd1" />
        </pattern>
        <pattern id="grid" width="62" height="32" patternUnits="userSpaceOnUse">
          <path d="m0 0 62 32m0-32L0 32" fill="none" stroke="#5881d5" strokeWidth=".6" opacity=".27" />
        </pattern>
        <radialGradient id="glow">
          <stop stopColor="#3466ff" stopOpacity=".42" />
          <stop offset="1" stopColor="#497aff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="310" height="190" fill="url(#grid)" />
      <ellipse cx="155" cy="121" rx="145" ry="72" fill="url(#glow)" />
      <g fill="none" stroke="#6b97f8" strokeWidth="1.1">
        <path d="M8 150l77-39h43M1 66l60 30h54M139 110h84l86 44M197 99l90-46M93 187l80-42h50l62 32" />
        <ellipse cx="154" cy="108" rx="118" ry="59" strokeDasharray="3 5" opacity=".8" />
      </g>
      <circle cx="43" cy="132" r="6" opacity=".16" fill="#416af3" />
      <circle cx="43" cy="132" r="3" fill="#3968f4" stroke="white" />
      <circle cx="62" cy="96" r="6" opacity=".16" fill="#416af3" />
      <circle cx="62" cy="96" r="3" fill="#3968f4" stroke="white" />
      <circle cx="249" cy="72" r="6" opacity=".16" fill="#416af3" />
      <circle cx="249" cy="72" r="3" fill="#3968f4" stroke="white" />
      <circle cx="269" cy="133" r="6" opacity=".16" fill="#416af3" />
      <circle cx="269" cy="133" r="3" fill="#3968f4" stroke="white" />
      <circle cx="92" cy="56" r="6" opacity=".16" fill="#416af3" />
      <circle cx="92" cy="56" r="3" fill="#3968f4" stroke="white" />
      <circle cx="223" cy="145" r="6" opacity=".16" fill="#416af3" />
      <circle cx="223" cy="145" r="3" fill="#3968f4" stroke="white" />
      <g transform="translate(153 116)">
        <path
          d="M-81 0q0 6 9 10l60 30q12 6 24 0l60-30q10-5 9-10v8q0 6-9 10L12 48q-12 6-24 0l-60-30q-9-4-9-10Z"
          fill="url(#rim)"
        />
        <path
          d="M-72-10l60-29q12-6 24 0l60 29q18 10 0 20L12 40q-12 6-24 0L-72 10q-18-10 0-20Z"
          fill="url(#slab)"
          stroke="#fff"
          strokeWidth="1.4"
        />
        <path
          d="M-60-8l50-25q10-4 20 0L60-8q16 8 0 16L10 33q-10 4-20 0L-60 8q-16-8 0-16Z"
          fill="#7496ff"
          opacity=".4"
        />
        <ellipse cx="4" cy="0" rx="55" ry="27" fill="url(#glow)" />
        <path d="M-43-17v18q0 6 11 11l21 9q11 4 22 0l21-9Q43 7 43 1v-18" fill="#5e76ab" />
        <path d="M-46-76V-4q0 7 12 12l22 9q12 5 24 0l22-9q12-4 12-12v-72" fill="url(#bodywall)" />
        <path
          d="M-34-83l22-9q12-5 24 0l22 9q24 9 0 19l-22 9q-12 5-24 0l-22-9q-24-10 0-19Z"
          fill="url(#lid)"
          stroke="#fff"
          strokeWidth="1.6"
        />
        <path
          d="M-28-80l19-8q9-4 18 0l19 8q17 6 0 13L9-59q-9 4-18 0l-19-8q-17-7 0-13Z"
          fill="url(#mesh)"
          stroke="#aec1ef"
        />
        <path d="M-34-73q34-11 68 0m-49 10q15 5 30 0" stroke="#c6d7f7" opacity=".5" fill="none" />
        <path d="M1-19V5" stroke="#9dabcd" strokeWidth="3" strokeLinecap="round" />
        <path d="M1-17V4" stroke="#47a6ff" strokeWidth="2" strokeLinecap="round" />
        <circle cx="1" cy="5" r="2" fill="#36eacf" />
      </g>
    </svg>
  )
}
