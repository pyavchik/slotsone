import { BasePage } from './BasePage.js';
import { TEST_CONFIG } from '../data/test-config.js';

class CVLandingPage extends BasePage {
  get pageSelector() {
    return '[data-testid="cv-title"]';
  }

  // Selectors
  private get slotsButton() { return '[data-testid="cv-open-slots"]'; }

  async open(): Promise<void> {
    await super.open(TEST_CONFIG.paths.landing);
  }

  async clickSlotsButton(): Promise<void> {
    // There are multiple "cv-open-slots" buttons (header + footer); click the first
    const buttons = await $$(this.slotsButton);
    const len = await buttons.length;
    if (len > 0) {
      await buttons[0].scrollIntoView();
      await buttons[0].click();
    }
  }

  async getTitle(): Promise<string> {
    return await this.getText(this.pageSelector);
  }
}

export default new CVLandingPage();
