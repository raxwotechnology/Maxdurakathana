// Koko wordmark. /koko.png is 2000x1000 with large white margins, so the image is
// positioned inside an overflow-hidden box cropped to the lettering (3.2:1).
const KokoLogo = ({ height = 16, className = '' }) => (
  <span
    role="img"
    aria-label="Koko"
    className={`relative inline-block overflow-hidden flex-shrink-0 ${className}`}
    style={{ height, aspectRatio: '3.2 / 1' }}
  >
    <img
      src="/koko.png"
      alt=""
      draggable={false}
      style={{ position: 'absolute', width: '104.17%', left: '-2.08%', top: '-33.3%', maxWidth: 'none' }}
    />
  </span>
);

export default KokoLogo;
