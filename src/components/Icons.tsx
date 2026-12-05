/** 画面で使う小さなアイコン。線の太さと大きさをそろえるため、ここに集める。 */
type IconProps = { size?: number };

function Svg({ size = 16, children }: { size?: number; children: React.ReactNode }) {
  return <svg className="icon-svg" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
}

export const PlayIcon = ({ size }: IconProps) => <Svg size={size}><path d="M5 3.5v9l7-4.5z" fill="currentColor" stroke="none" /></Svg>;
export const StopIcon = ({ size }: IconProps) => <Svg size={size}><rect x="4" y="4" width="8" height="8" rx="1" fill="currentColor" stroke="none" /></Svg>;
export const LockIcon = ({ size }: IconProps) => <Svg size={size}><rect x="3.5" y="7" width="9" height="6.5" rx="1.2" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></Svg>;
export const UnlockIcon = ({ size }: IconProps) => <Svg size={size}><rect x="3.5" y="7" width="9" height="6.5" rx="1.2" /><path d="M5.5 7V5a2.5 2.5 0 0 1 4.8-1" /></Svg>;
export const TapIcon = ({ size }: IconProps) => <Svg size={size}><rect x="2.5" y="7" width="11" height="2.6" rx="1.3" fill="currentColor" stroke="none" /></Svg>;
export const LongIcon = ({ size }: IconProps) => <Svg size={size}><rect x="5.5" y="3" width="5" height="10" rx="1" fill="currentColor" fillOpacity=".35" stroke="none" /><rect x="3" y="2" width="10" height="2.4" rx="1.2" fill="currentColor" stroke="none" /><rect x="3" y="11.6" width="10" height="2.4" rx="1.2" fill="currentColor" stroke="none" /></Svg>;
export const FolderIcon = ({ size }: IconProps) => <Svg size={size}><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" /></Svg>;
export const MusicIcon = ({ size }: IconProps) => <Svg size={size}><path d="M6 12V3.5l7-1.5v8.5" /><circle cx="4.3" cy="12" r="1.8" /><circle cx="11.3" cy="10.5" r="1.8" /></Svg>;
export const FileIcon = ({ size }: IconProps) => <Svg size={size}><path d="M4 1.8h5.2L12.5 5v9.2H4z" /><path d="M9 1.8V5.2h3.4" /><path d="M6 8.5h4.5M6 11h4.5" /></Svg>;
export const ReloadIcon = ({ size }: IconProps) => <Svg size={size}><path d="M13 8a5 5 0 1 1-1.6-3.7" /><path d="M13 2.5v3h-3" /></Svg>;
export const SettingsIcon = ({ size }: IconProps) => <Svg size={size}><path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6" /><circle cx="10" cy="4.5" r="1.6" /><circle cx="6" cy="11.5" r="1.6" /></Svg>;
export const SpeakerIcon = ({ size, muted }: IconProps & { muted?: boolean }) => <Svg size={size}><path d="M3 6.2h2.2L8.5 3.5v9L5.2 9.8H3z" />{muted ? <path d="M11 6.5l3 3M14 6.5l-3 3" /> : <path d="M11 5.8a3 3 0 0 1 0 4.4M12.8 4.2a5.2 5.2 0 0 1 0 7.6" />}</Svg>;
export const FollowIcon = ({ size }: IconProps) => <Svg size={size}><path d="M2.5 8h8.5M8.5 5l3 3-3 3" /><path d="M13.5 3.5v9" /></Svg>;
export const SearchIcon = ({ size }: IconProps) => <Svg size={size}><circle cx="7" cy="7" r="4.2" /><path d="M10.2 10.2 13.5 13.5" /></Svg>;
export const ChevronIcon = ({ size = 12 }: IconProps) => <Svg size={size}><path d="M4.5 6.5 8 10l3.5-3.5" /></Svg>;

/** アプリのしるし。レーンとノーツを図案化したもの。 */
export function LogoMark() {
  return (
    <svg className="logo-mark" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <rect width="22" height="22" rx="5" fill="var(--accent)" />
      {[4, 7.5, 11, 14.5, 18].map((x) => <rect key={x} x={x - 0.5} y="4" width="1" height="14" fill="#1a1208" opacity=".28" />)}
      <rect x="2.5" y="13" width="6" height="2.2" rx="1.1" fill="#1a1208" />
      <rect x="9.5" y="9" width="6" height="2.2" rx="1.1" fill="#1a1208" />
      <rect x="13" y="5" width="6" height="2.2" rx="1.1" fill="#1a1208" />
    </svg>
  );
}
