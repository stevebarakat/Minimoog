import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
import { Github, Info, Scale } from "lucide-react";
import { About } from "./About";
import { Licenses } from "./Licenses";
import Row from "../Row";
import styles from "./Footer.module.css";

function Footer() {
  const [aboutOpen, setAboutOpen] = useState(false);
  const [licensesOpen, setLicensesOpen] = useState(false);
  return (
    <div className={styles.footer}>
      <Row justify="center" gap="var(--spacing-md)" wrap>
        <Dialog.Root open={aboutOpen} onOpenChange={setAboutOpen}>
          <Dialog.Trigger
            className={styles.footerLink}
            aria-label="About this unofficial recreation"
          >
            <Info size={14} aria-hidden="true" focusable="false" />
            About
          </Dialog.Trigger>
          {aboutOpen && <About />}
        </Dialog.Root>
        <span className={styles.separator} aria-hidden="true" />
        <Dialog.Root open={licensesOpen} onOpenChange={setLicensesOpen}>
          <Dialog.Trigger className={styles.footerLink}>
            <Scale size={14} aria-hidden="true" focusable="false" />
            Licenses and Credits
          </Dialog.Trigger>
          {licensesOpen && <Licenses />}
        </Dialog.Root>
        <span className={styles.separator} aria-hidden="true" />
        <a
          className={styles.footerLink}
          href="https://github.com/stevebarakat/minimoog"
          target="_blank"
          rel="noopener noreferrer"
        >
          <Github size={14} aria-hidden="true" focusable="false" />
          Source Code
        </a>
      </Row>
    </div>
  );
}

export default Footer;
