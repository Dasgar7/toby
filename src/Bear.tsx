/** The Toby mascot drawn with SVG: a friendly brown bear on a warm circle. */
import React from 'react';
import Svg, { Circle, Defs, Ellipse, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

export function Bear({ size = 40 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 120 120">
      <Defs>
        <LinearGradient id="tobyBg" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFE7C2" />
          <Stop offset="1" stopColor="#F29A4E" />
        </LinearGradient>
        <RadialGradient id="tobyFur" cx="0.4" cy="0.3" r="0.85">
          <Stop offset="0" stopColor="#BE7C41" />
          <Stop offset="1" stopColor="#7A4821" />
        </RadialGradient>
        <RadialGradient id="tobyMuzzle" cx="0.5" cy="0.35" r="0.75">
          <Stop offset="0" stopColor="#FFEACB" />
          <Stop offset="1" stopColor="#EDBF8A" />
        </RadialGradient>
      </Defs>
      <Circle cx="60" cy="60" r="60" fill="url(#tobyBg)" />
      <Circle cx="29" cy="35" r="17" fill="#8B5529" />
      <Circle cx="91" cy="35" r="17" fill="#8B5529" />
      <Circle cx="29" cy="36" r="9" fill="#DCA067" />
      <Circle cx="91" cy="36" r="9" fill="#DCA067" />
      <Ellipse cx="60" cy="69" rx="41" ry="37" fill="url(#tobyFur)" />
      <Ellipse cx="31" cy="78" rx="7" ry="5" fill="#F2A37B" opacity="0.5" />
      <Ellipse cx="89" cy="78" rx="7" ry="5" fill="#F2A37B" opacity="0.5" />
      <Ellipse cx="60" cy="83" rx="21" ry="15.5" fill="url(#tobyMuzzle)" />
      <Ellipse cx="45" cy="63" rx="6.2" ry="7.5" fill="#231509" />
      <Ellipse cx="75" cy="63" rx="6.2" ry="7.5" fill="#231509" />
      <Circle cx="43" cy="60" r="2.4" fill="#FFFFFF" opacity="0.95" />
      <Circle cx="73" cy="60" r="2.4" fill="#FFFFFF" opacity="0.95" />
      <Circle cx="47.3" cy="66" r="1.1" fill="#FFFFFF" opacity="0.55" />
      <Circle cx="77.3" cy="66" r="1.1" fill="#FFFFFF" opacity="0.55" />
      <Path d="M52.5 77 Q60 72 67.5 77 Q66.5 83.5 60 85.5 Q53.5 83.5 52.5 77 Z" fill="#2A180B" />
      <Ellipse cx="58" cy="76.5" rx="2.1" ry="1.1" fill="#FFFFFF" opacity="0.35" />
      <Path d="M60 85 Q60 90 54 90.5 M60 85 Q60 90 66 90.5" stroke="#3A2210" strokeWidth="2.4" strokeLinecap="round" fill="none" />
    </Svg>
  );
}

/** Demo image for the sample trail: a cozy cabin in the snow at sunset. */
export function CozyCabinArt() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 300 240" preserveAspectRatio="xMidYMid slice">
      <Defs>
        <LinearGradient id="cabinSky" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#2A2148" />
          <Stop offset="0.45" stopColor="#C3657A" />
          <Stop offset="0.78" stopColor="#F6A25B" />
          <Stop offset="1" stopColor="#FFD79E" />
        </LinearGradient>
        <LinearGradient id="cabinSnow" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFF4E4" />
          <Stop offset="1" stopColor="#9FB2D8" />
        </LinearGradient>
        <LinearGradient id="cabinWindow" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFF0B8" />
          <Stop offset="1" stopColor="#FFB04A" />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="300" height="240" fill="url(#cabinSky)" />
      <Circle cx="212" cy="150" r="34" fill="#FFE2A8" opacity="0.95" />
      <Circle cx="212" cy="150" r="52" fill="#FFD08A" opacity="0.22" />
      <Path d="M0 170 L52 112 L96 160 L140 104 L196 168 L238 126 L300 172 L300 240 L0 240 Z" fill="#5C4B7C" opacity="0.85" />
      <Path d="M52 112 L66 131 L52 127 L40 133 Z M140 104 L156 124 L140 119 L126 126 Z M238 126 L250 141 L238 137 L226 143 Z" fill="#FFF1E2" opacity="0.9" />
      <Path d="M0 196 Q70 172 150 190 T300 186 L300 240 L0 240 Z" fill="url(#cabinSnow)" />
      {/* pines */}
      <Path d="M36 196 L50 156 L64 196 Z M42 180 L50 150 L58 180 Z" fill="#21415A" />
      <Path d="M240 200 L256 152 L272 200 Z M247 180 L256 146 L265 180 Z" fill="#1E3A52" />
      {/* cabin */}
      <Rect x="112" y="140" width="86" height="56" rx="3" fill="#6B3E26" />
      <Rect x="112" y="140" width="86" height="56" rx="3" fill="none" stroke="#472717" strokeWidth="2" />
      <Path d="M100 143 L155 100 L210 143 Z" fill="#8A4C2C" />
      <Path d="M100 143 L155 100 L210 143 L200 143 L155 109 L110 143 Z" fill="#FFF5E8" />
      <Path d="M155 100 L210 143 L206 143 L155 106 Z" fill="#E7D5C6" />
      <Rect x="184" y="104" width="13" height="24" rx="2" fill="#5A3520" />
      <Path d="M100 143 L155 100 L210 143" fill="none" stroke="#3A2112" strokeWidth="3" strokeLinecap="round" />
      {/* snow pile on roof */}
      <Path d="M128 127 Q140 118 152 123 T176 125 L170 132 L134 133 Z" fill="#FFF7EC" />
      <Circle cx="190" cy="96" r="6" fill="#FFF3E4" opacity="0.55" />
      <Circle cx="196" cy="84" r="8" fill="#FFF3E4" opacity="0.4" />
      <Circle cx="202" cy="70" r="10" fill="#FFF3E4" opacity="0.25" />
      {/* door and windows */}
      <Rect x="148" y="164" width="16" height="32" rx="2" fill="#3E2314" />
      <Circle cx="160" cy="181" r="1.6" fill="#FFD080" />
      <Rect x="122" y="156" width="18" height="17" rx="2" fill="url(#cabinWindow)" />
      <Rect x="172" y="156" width="18" height="17" rx="2" fill="url(#cabinWindow)" />
      <Path d="M131 156 V173 M122 164.5 H140 M181 156 V173 M172 164.5 H190" stroke="#472717" strokeWidth="1.6" />
      <Ellipse cx="131" cy="177" rx="18" ry="5" fill="#FFB04A" opacity="0.22" />
      <Ellipse cx="181" cy="177" rx="18" ry="5" fill="#FFB04A" opacity="0.22" />
      {/* snowflakes */}
      <Circle cx="28" cy="40" r="2" fill="#FFFFFF" opacity="0.8" />
      <Circle cx="70" cy="24" r="1.6" fill="#FFFFFF" opacity="0.7" />
      <Circle cx="108" cy="52" r="2" fill="#FFFFFF" opacity="0.75" />
      <Circle cx="168" cy="36" r="1.8" fill="#FFFFFF" opacity="0.7" />
      <Circle cx="236" cy="30" r="2" fill="#FFFFFF" opacity="0.8" />
      <Circle cx="272" cy="62" r="1.6" fill="#FFFFFF" opacity="0.7" />
      <Circle cx="24" cy="96" r="1.8" fill="#FFFFFF" opacity="0.6" />
      <Circle cx="88" cy="82" r="1.4" fill="#FFFFFF" opacity="0.7" />
      <Circle cx="280" cy="112" r="1.6" fill="#FFFFFF" opacity="0.6" />
    </Svg>
  );
}
