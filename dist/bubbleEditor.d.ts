export interface WorkflowParameter {
    key: string;
    type: 'text' | 'number' | 'yes/no' | 'date' | 'geographic address' | 'file' | 'image' | 'list';
    optional?: boolean;
}
export interface CreateWorkflowOptions {
    name: string;
    parameters?: WorkflowParameter[];
    exposeAsApi?: boolean;
    requireAuthentication?: boolean;
}
export declare class BubbleEditor {
    private browser;
    private context;
    private page;
    /**
     * Launch browser. Tries to connect to existing Chrome via CDP first,
     * falls back to launching with saved session cookies.
     */
    launch(): Promise<void>;
    /**
     * Save current session cookies for reuse
     */
    saveSession(): Promise<void>;
    /**
     * Navigate to Backend Workflows tab and wait for editor to load
     */
    navigateToBackendWorkflows(): Promise<void>;
    /**
     * Create a new Backend Workflow with the given configuration
     */
    createWorkflow(options: CreateWorkflowOptions): Promise<{
        success: boolean;
        message: string;
    }>;
    /**
     * Add a parameter to the current workflow being configured
     */
    private addParameter;
    /**
     * List existing backend workflows by reading the editor UI
     */
    listWorkflows(): Promise<{
        success: boolean;
        workflows: string[];
        message: string;
    }>;
    /**
     * Take a screenshot of the current editor state (for debugging)
     */
    screenshot(): Promise<string>;
    /**
     * Close browser connection
     */
    close(): Promise<void>;
}
//# sourceMappingURL=bubbleEditor.d.ts.map