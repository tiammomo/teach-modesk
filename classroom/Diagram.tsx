import * as React from 'react'
import * as deskUI from '../packages/web/state'
import {
  Database,
  SquareTerminal,
  GitBranch,
  Check,
  CodeXml,
  Bell,
  Network,
  Send,
  Layers,
  Gpu,
  Brain,
  ScanSearch,
  Orbit,
  Film,
  ScanLine,
} from 'lucide-react'

export default deskUI.view('Diagram', ($input, $send) => {
  const symbols = {
    order: [Database, Check, CodeXml],
    incident: [Bell, Send, SquareTerminal],
    engineering: [GitBranch, Network, Layers],
    compute: [Gpu, Brain, ScanSearch],
    visual: [Orbit, Film, ScanLine],
  }
  return () => (
    <>
      <svg
        {...deskUI.attributeProps($input)}
        viewBox={'0 0 518 218'}
        fill={'none'}
        xmlns={'http://www.w3.org/2000/svg'}
        aria-hidden={'true'}
        className={'diagram'}
      >
        <defs>
          <linearGradient id={'edge'} x2={'.95'} y2={'1'}>
            <stop stopColor={'#aba6ff'} />
            <stop offset={'.49'} stopColor={'#635eea'} />
            <stop offset={'1'} stopColor={'#332c99'} />
          </linearGradient>
          <linearGradient id={'pane'} x2={'.8'} y2={'.95'}>
            <stop stopColor={'#fafaff'} />
            <stop offset={'1'} stopColor={'#cdcdff'} />
          </linearGradient>
          <linearGradient id={'term'} x2={'1'} y2={'1'}>
            <stop stopColor={'#6259ed'} />
            <stop offset={'1'} stopColor={'#39348e'} />
          </linearGradient>
          <linearGradient id={'teal'} x2={'.75'} y2={'1'}>
            <stop stopColor={'#48e7d0'} />
            <stop offset={'1'} stopColor={'#04968e'} />
          </linearGradient>
          <filter id={'shade'} x={'-80%'} y={'-60%'} width={'260%'} height={'260%'}>
            <feDropShadow dx={'0'} dy={'10'} stdDeviation={'8'} floodColor={'#4134a0'} floodOpacity={'.18'} />
          </filter>
          <pattern id={'grid'} width={'86'} height={'46'} patternUnits={'userSpaceOnUse'}>
            <path d={'m0 0 86 46m0-46L0 46'} stroke={'#6965cb'} opacity={'.11'} />
            <circle cx={'43'} cy={'23'} r={'1.7'} fill={'#7971d9'} opacity={'.32'} />
          </pattern>
          <linearGradient id={'fade'}>
            <stop stopColor={'white'} stopOpacity={'0'} />
            <stop offset={'.45'} stopColor={'white'} />
          </linearGradient>
          <mask id={'fader'}>
            <rect width={'518'} height={'218'} fill={'url(#fade)'} />
          </mask>
        </defs>
        <path d={'M0 0H518V218H0Z'} fill={'url(#grid)'} mask={'url(#fader)'} />
        <g stroke={'#8074e5'} strokeWidth={'1.4'} strokeDasharray={'5 5'} strokeLinejoin={'round'}>
          <path
            d={'m40 157 100-53 90 48 178-95 77 41 46-24M72 82l53 28 43-23M286 194l108-58 85 46M298 14l81 42'}
          />
        </g>
        <g fill={'#8778f7'} stroke={'white'} strokeWidth={'2.5'}>
          <circle cx={'74'} cy={'83'} r={'5'} />
          <circle cx={'480'} cy={'181'} r={'5'} />
          <circle cx={'485'} cy={'98'} r={'5'} />
        </g>
        <g filter={'url(#shade)'}>
          <path d={'M156 140v10q0 4 7 8l87 46q8 4 16 0l106-56q7-4 7-8v-10'} fill={'url(#edge)'} />
          <path
            d={'M162 133l103-55q7-4 14 0l95 47q11 6 0 12l-107 57q-9 5-17 0l-88-47q-13-7 0-14'}
            fill={'#9b96f6'}
            stroke={'#e0e1ff'}
            strokeWidth={'2'}
          />
          <path d={'M156 125v9q0 5 7 8l87 47q8 4 16 0l106-56q7-4 7-8v-9'} fill={'url(#edge)'} />
          <path
            d={'M162 118l103-55q7-4 14 0l95 47q11 6 0 12l-107 57q-9 5-17 0l-88-47q-13-7 0-14'}
            fill={'url(#pane)'}
            stroke={'#fff'}
            strokeWidth={'2'}
          />
          <g transform={'matrix(.96 .45 0 1 185 8)'}>
            <rect x={'-6'} y={'4'} width={'132'} height={'103'} rx={'10'} fill={'#8c85f2'} />
            <rect
              width={'133'}
              height={'103'}
              rx={'10'}
              fill={'url(#pane)'}
              stroke={'#fff'}
              strokeWidth={'2'}
            />
            <rect x={'6'} y={'18'} width={'121'} height={'78'} rx={'5'} fill={'url(#term)'} />
            <g fill={'#645ad0'}>
              <circle cx={'11'} cy={'9'} r={'2.5'} />
              <circle cx={'19'} cy={'9'} r={'2.5'} opacity={'.65'} />
              <circle cx={'27'} cy={'9'} r={'2.5'} opacity={'.4'} />
            </g>
            <g strokeWidth={'4'} strokeLinecap={'round'}>
              <path d={'m18 33 6 5-6 5m12 0h9'} stroke={'#65ffdb'} strokeLinejoin={'round'} />
              <path d={'M18 57h13m7 0h28M26 78h16m8 0h35'} stroke={'#a69efa'} />
              <path d={'M72 57h27M18 68h19m7 0h16'} stroke={'#d3d9ff'} />
              <path d={'M67 68h18M49 37h33'} stroke={'#77f4dc'} />
            </g>
          </g>
          <g transform={'matrix(.91 -.45 0 1 333 42)'}>
            <rect y={'4'} width={'71'} height={'71'} rx={'15'} fill={'url(#edge)'} />
            <rect
              width={'71'}
              height={'70'}
              rx={'15'}
              fill={'url(#pane)'}
              stroke={'white'}
              strokeWidth={'2'}
            />
            <deskUI.Dynamic
              as={symbols[$input.track][0]}
              x={'16'}
              y={'15'}
              width={'39'}
              height={'39'}
              color={'#5848d4'}
              strokeWidth={1.8}
            />
          </g>
          <g transform={'matrix(.92 .42 0 1 105 84)'}>
            <rect y={'5'} width={'59'} height={'59'} rx={'13'} fill={'#7266de'} />
            <rect
              width={'59'}
              height={'59'}
              rx={'13'}
              fill={'url(#pane)'}
              stroke={'#fff'}
              strokeWidth={'2'}
            />
            <deskUI.Dynamic
              as={symbols[$input.track][2]}
              x={'13'}
              y={'12'}
              width={'33'}
              height={'33'}
              color={'#6555d9'}
            />
          </g>
          <g transform={'matrix(.94 -.39 0 1 367 142)'}>
            <rect y={'5'} width={'51'} height={'51'} rx={'13'} fill={'#127b84'} />
            <rect
              width={'51'}
              height={'51'}
              rx={'13'}
              fill={'url(#teal)'}
              stroke={'#8bfbe3'}
              strokeWidth={'1.5'}
            />
            <deskUI.Dynamic
              as={symbols[$input.track][1]}
              x={'11'}
              y={'10'}
              width={'30'}
              height={'30'}
              color={'white'}
              strokeWidth={2.8}
            />
          </g>
        </g>
      </svg>
    </>
  )
})
