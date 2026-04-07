import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
const BUBBLE_APP_ID = process.env.BUBBLE_APP_ID || 'uxcooperativas';
const BUBBLE_EDITOR_URL = `https://bubble.io/page?id=${BUBBLE_APP_ID}`;
const BUBBLE_BACKEND_URL = `https://bubble.io/page?id=${BUBBLE_APP_ID}&tab=Backend%20workflows`;
// Path to store browser session cookies
const COOKIES_PATH = path.join(process.cwd(), '.bubble-session.json');
export class BubbleEditor {
    browser = null;
    context = null;
    page = null;
    /**
     * Launch browser. Tries to connect to existing Chrome via CDP first,
     * falls back to launching with saved session cookies.
     */
    async launch() {
        // Try CDP connection first (user has Chrome open with --remote-debugging-port=9222)
        try {
            this.browser = await chromium.connectOverCDP('http://localhost:9222');
            const contexts = this.browser.contexts();
            if (contexts.length > 0) {
                this.context = contexts[0];
                const pages = this.context.pages();
                this.page = pages.length > 0 ? pages[0] : await this.context.newPage();
                console.error('[BubbleEditor] Connected via CDP to existing browser');
                return;
            }
        }
        catch {
            console.error('[BubbleEditor] CDP connection failed, launching new browser');
        }
        // Launch new browser with persistent context (keeps login)
        const userDataDir = path.join(process.cwd(), '.bubble-browser-data');
        this.context = await chromium.launchPersistentContext(userDataDir, {
            headless: false,
            channel: 'chrome',
            viewport: { width: 1920, height: 1080 },
            args: ['--disable-blink-features=AutomationControlled'],
        });
        // Load saved cookies if they exist
        if (fs.existsSync(COOKIES_PATH)) {
            const cookies = JSON.parse(fs.readFileSync(COOKIES_PATH, 'utf-8'));
            await this.context.addCookies(cookies);
        }
        this.page = this.context.pages()[0] || await this.context.newPage();
        console.error('[BubbleEditor] Launched new browser instance');
    }
    /**
     * Save current session cookies for reuse
     */
    async saveSession() {
        if (!this.context)
            return;
        const cookies = await this.context.cookies();
        fs.writeFileSync(COOKIES_PATH, JSON.stringify(cookies, null, 2));
        console.error('[BubbleEditor] Session saved');
    }
    /**
     * Navigate to Backend Workflows tab and wait for editor to load
     */
    async navigateToBackendWorkflows() {
        if (!this.page)
            throw new Error('Browser not launched');
        await this.page.goto(BUBBLE_BACKEND_URL, { waitUntil: 'networkidle', timeout: 60000 });
        // Wait for the editor to fully load
        await this.page.waitForTimeout(3000);
        // Check if we need to login
        const currentUrl = this.page.url();
        if (currentUrl.includes('login') || currentUrl.includes('signin')) {
            throw new Error('Not logged in to Bubble. Please login manually first:\n' +
                '1. Start Chrome with: chrome --remote-debugging-port=9222\n' +
                '2. Login to bubble.io in that Chrome instance\n' +
                '3. Try again');
        }
        console.error('[BubbleEditor] Navigated to Backend Workflows');
    }
    /**
     * Create a new Backend Workflow with the given configuration
     */
    async createWorkflow(options) {
        if (!this.page)
            throw new Error('Browser not launched');
        try {
            await this.navigateToBackendWorkflows();
            // Click "Click here to add a backend workflow" or the "+" button
            // The Bubble editor has a dropdown/menu for adding new workflows
            const addButton = await this.page.locator('text=Click here to add a backend workflow').first();
            const plusButton = await this.page.locator('[class*="add-workflow"], [data-testid*="add-workflow"]').first();
            if (await addButton.isVisible({ timeout: 5000 }).catch(() => false)) {
                await addButton.click();
            }
            else if (await plusButton.isVisible({ timeout: 3000 }).catch(() => false)) {
                await plusButton.click();
            }
            else {
                // Try right-clicking on the canvas area to get context menu
                const canvas = await this.page.locator('.workflow-canvas, .backend-workflow-area, [class*="workflow"]').first();
                if (await canvas.isVisible({ timeout: 3000 }).catch(() => false)) {
                    await canvas.click({ button: 'right' });
                    await this.page.waitForTimeout(500);
                }
                else {
                    // Last resort: look for any "new" or "add" button in the backend workflows area
                    const anyAddBtn = await this.page.locator('text=/new|add|criar/i').first();
                    if (await anyAddBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
                        await anyAddBtn.click();
                    }
                    else {
                        throw new Error('Could not find the "Add Backend Workflow" button. The Bubble UI may have changed.');
                    }
                }
            }
            await this.page.waitForTimeout(1000);
            // Select "New API workflow" from the dropdown menu
            const apiOption = await this.page.locator('text=/API Workflow|New API/i').first();
            if (await apiOption.isVisible({ timeout: 5000 }).catch(() => false)) {
                await apiOption.click();
            }
            await this.page.waitForTimeout(1000);
            // Fill in the workflow name
            // The workflow name input is usually the first text input in the workflow config panel
            const nameInput = await this.page.locator('input[placeholder*="workflow"], input[placeholder*="name"], .workflow-name-input, input[type="text"]').first();
            if (await nameInput.isVisible({ timeout: 5000 })) {
                await nameInput.click();
                await nameInput.fill(options.name);
                await this.page.waitForTimeout(500);
            }
            else {
                throw new Error('Could not find workflow name input field');
            }
            // Check "Expose as a public API workflow" if requested
            if (options.exposeAsApi !== false) {
                const exposeCheckbox = await this.page.locator('text=/expose as.*api|This workflow can be triggered/i').first();
                if (await exposeCheckbox.isVisible({ timeout: 3000 }).catch(() => false)) {
                    // Check if it has a nearby checkbox/toggle
                    const checkbox = await exposeCheckbox.locator('xpath=ancestor::label | preceding-sibling::input | following-sibling::input').first();
                    if (await checkbox.isVisible({ timeout: 2000 }).catch(() => false)) {
                        const isChecked = await checkbox.isChecked().catch(() => false);
                        if (!isChecked)
                            await checkbox.click();
                    }
                    else {
                        await exposeCheckbox.click();
                    }
                }
            }
            // Add parameters if specified
            if (options.parameters && options.parameters.length > 0) {
                for (const param of options.parameters) {
                    await this.addParameter(param);
                }
            }
            // Save/close the configuration (press Escape or click outside)
            await this.page.keyboard.press('Escape');
            await this.page.waitForTimeout(1000);
            // Save session for next time
            await this.saveSession();
            return {
                success: true,
                message: `Backend Workflow "${options.name}" created successfully. ${options.exposeAsApi !== false ? 'Exposed as API endpoint.' : ''} ${options.parameters ? `${options.parameters.length} parameters added.` : ''}`,
            };
        }
        catch (error) {
            // Take screenshot for debugging
            const screenshotPath = path.join(process.cwd(), `debug-screenshot-${Date.now()}.png`);
            await this.page?.screenshot({ path: screenshotPath }).catch(() => { });
            return {
                success: false,
                message: `Failed to create workflow: ${error.message}. Debug screenshot saved to ${screenshotPath}`,
            };
        }
    }
    /**
     * Add a parameter to the current workflow being configured
     */
    async addParameter(param) {
        if (!this.page)
            throw new Error('Browser not launched');
        // Click "Add a new parameter" or "+" for parameters
        const addParamBtn = await this.page.locator('text=/add.*parameter|new.*parameter|adicionar.*parâmetro/i').first();
        if (await addParamBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
            await addParamBtn.click();
            await this.page.waitForTimeout(500);
        }
        // Fill parameter key
        const keyInput = await this.page.locator('input[placeholder*="Key"], input[placeholder*="key"], input[placeholder*="name"]').last();
        if (await keyInput.isVisible({ timeout: 3000 })) {
            await keyInput.fill(param.key);
            await this.page.waitForTimeout(300);
        }
        // Select parameter type from dropdown
        const typeDropdown = await this.page.locator('text=/select.*type|choose.*type/i, [class*="type-selector"], [class*="dropdown"]').last();
        if (await typeDropdown.isVisible({ timeout: 3000 }).catch(() => false)) {
            await typeDropdown.click();
            await this.page.waitForTimeout(300);
            // Select the type
            const typeOption = await this.page.locator(`text="${param.type}"`).first();
            if (await typeOption.isVisible({ timeout: 3000 }).catch(() => false)) {
                await typeOption.click();
            }
        }
        // Set optional if needed
        if (param.optional) {
            const optionalCheckbox = await this.page.locator('text=/optional/i').last();
            if (await optionalCheckbox.isVisible({ timeout: 2000 }).catch(() => false)) {
                await optionalCheckbox.click();
            }
        }
        await this.page.waitForTimeout(500);
    }
    /**
     * List existing backend workflows by reading the editor UI
     */
    async listWorkflows() {
        if (!this.page)
            throw new Error('Browser not launched');
        try {
            await this.navigateToBackendWorkflows();
            // Wait for workflows to load
            await this.page.waitForTimeout(2000);
            // Try to find workflow items in the sidebar/list
            const workflowElements = await this.page.locator('[class*="workflow-item"], [class*="workflow-name"], .workflow-list-item').all();
            const workflows = [];
            for (const el of workflowElements) {
                const text = await el.textContent();
                if (text)
                    workflows.push(text.trim());
            }
            // Save session
            await this.saveSession();
            return {
                success: true,
                workflows,
                message: `Found ${workflows.length} backend workflows`,
            };
        }
        catch (error) {
            return {
                success: false,
                workflows: [],
                message: `Failed to list workflows: ${error.message}`,
            };
        }
    }
    /**
     * Take a screenshot of the current editor state (for debugging)
     */
    async screenshot() {
        if (!this.page)
            throw new Error('Browser not launched');
        const screenshotPath = path.join(process.cwd(), `bubble-editor-${Date.now()}.png`);
        await this.page.screenshot({ path: screenshotPath, fullPage: true });
        return screenshotPath;
    }
    /**
     * Close browser connection
     */
    async close() {
        if (this.browser) {
            await this.browser.close().catch(() => { });
            this.browser = null;
        }
        if (this.context) {
            await this.context.close().catch(() => { });
            this.context = null;
        }
        this.page = null;
    }
}
//# sourceMappingURL=bubbleEditor.js.map