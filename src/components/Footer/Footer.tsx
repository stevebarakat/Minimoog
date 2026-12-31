import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
import { About } from "./About";
import Row from "../Row";
import styles from "./Footer.module.css";

function Footer() {
  const [aboutOpen, setAboutOpen] = useState(false);
  return (
    <Dialog.Root open={aboutOpen} onOpenChange={setAboutOpen}>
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
        <Dialog.Trigger className={styles.aboutButton} aria-label="About this unofficial recreation">About</Dialog.Trigger>
      </Row>
    </div>
    {aboutOpen && <About />}
    </Dialog.Root>
  );
}

export default Footer;
