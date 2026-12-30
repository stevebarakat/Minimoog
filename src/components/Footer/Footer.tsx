import Row from "../Row";
import styles from "./Footer.module.css";

function Footer() {
  return (
    <div className={styles.footer}>
      <Row justify="center" gap="var(--spacing-md)" wrap>
        <span>&copy; {new Date().getFullYear()} Steve Barakat</span>
        <a
          href="/audio/moog-filters/NOTICE.html"
          target="_blank"
          rel="noopener noreferrer"
        >
          Filter &copy; 2004 Victor Lazzarini · Licenses
        </a>
        <a
          href="https://github.com/stevebarakat/minimoog"
          target="_blank"
          rel="noopener noreferrer"
        >
          View project on GitHub
        </a>
      </Row>
    </div>
  );
}

export default Footer;
