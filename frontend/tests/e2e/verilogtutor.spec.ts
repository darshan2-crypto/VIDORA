import { expect, test } from '@playwright/test';
import JSZip from 'jszip';

test.describe('VIDORA Full-Stack End-to-End Integration', () => {
  test('exercises Projects CRUD, RTL simulation + VCD waveform, AI scoped patch, Circuit, FSM, Learn, and Challenges', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      consoleErrors.push(err.message);
    });
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    const ephemeralProjName = `E2E_Counter_${Date.now().toString(36)}`;

    // 1. Landing Page Full-Page 3D Semiconductor Silicon Background (no code/waveform boxes) & Dashboard
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'VIDORA', level: 1 })).toBeVisible();
    const siliconBgCanvas = page.locator('[data-testid="landing-3d-silicon-background"] canvas');
    await expect(siliconBgCanvas).toBeVisible();
    const siliconBox = await siliconBgCanvas.boundingBox();
    expect(siliconBox && siliconBox.width >= 1000 && siliconBox.height >= 600).toBeTruthy();
    await expect(page.getByText(/counter4\.v/i)).toHaveCount(0);
    await expect(page.getByPlaceholder(/Filter signals/i)).toHaveCount(0);
    await page.getByRole('link', { name: 'Dashboard' }).first().click();
    await expect(page).toHaveURL(/\/dashboard/);

    // 2. Projects Page: Create ephemeral Counter project
    await page.getByRole('link', { name: 'Projects' }).first().click();
    await expect(page).toHaveURL(/\/projects/);
    await page.getByRole('button', { name: /New Project/i }).click();
    await page.getByPlaceholder('e.g. Lab 3 - 4-Bit ALU').fill(ephemeralProjName);
    const selects = page.locator('form select');
    await selects.nth(2).selectOption('counter');
    await page.getByRole('button', { name: /Create & Open/i }).click();
    await expect(page).toHaveURL(/\/playground\//);
    await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15_000 });

    // 3. RTL Playground: Add extra file, Compile & Run Simulation -> VCD Waveform SVG
    await page.getByRole('button', { name: 'New File' }).click();
    await page.getByPlaceholder('module.v').fill('extra_tmp.v');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByText('extra_tmp.v').first()).toBeVisible();

    await page.getByRole('button', { name: 'Run Simulation' }).click();
    await expect(page.getByText(/COMPLETED/i)).toBeVisible({ timeout: 20_000 });
    // Verify Waveform Viewer auto-switched and rendered multi-signal counter VCD
    await expect(page.getByText(/Scale:/i)).toBeVisible();
    await expect(page.getByTitle('tb_counter4.count')).toBeVisible();

    // Verify Debug Assistant strict single-file scope + enhanced AI modes (Explain, Testbench, Waveform)
    await page.locator('button:has-text("counter4.v")').first().click();
    await page.getByRole('button', { name: /Debug Assistant/i }).click();
    await expect(page.getByText(/Edit scope:.*only/i)).toBeVisible();
    await page.getByRole('button', { name: /Explain Line-by-Line/i }).click();
    await expect(page.getByText(/Line-by-Line Walkthrough/i)).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Optimize & Metrics/i }).click();
    await expect(page.getByText(/Optimization Report/i)).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Generate Testbench/i }).click();
    await expect(page.getByText(/Generated Testbench \/ Helper Code/i)).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Analyze Waveform/i }).click();
    await expect(page.getByText(/Waveform Trace Analysis/i)).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Auto-Fix/i }).click();
    await expect(page.getByText(/AI Assistant/i)).toBeVisible({ timeout: 10_000 });

    // 4. Visual Circuit Designer: Auto-synced counter4 + 4-bit incrementer truth table + dynamic RTL edit + Preset Truth Table + DFF
    await page.getByRole('link', { name: 'Circuit Designer' }).first().click();
    await expect(page).toHaveURL(/\/circuit/);
    await expect(page.getByText(/Synced Circuit from 'counter4\.v'/i)).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Truth Table/i }).first().click();
    await expect(page.getByRole('cell', { name: '0010' }).first()).toBeVisible();
    await expect(page.getByRole('cell', { name: '0110' }).first()).toBeVisible();
    await page.getByTitle(/View or Edit Verilog RTL to Auto-Generate Circuit/i).click();
    await page.getByLabel('Verilog RTL Circuit Source').fill(
      'module custom_nand(input wire a, b, output wire out_nand); assign out_nand = ~(a & b); endmodule',
    );
    await page.getByRole('button', { name: 'Apply Code to Circuit' }).click();
    await expect(page.getByText('NAND').first()).toBeVisible();
    await expect(page.getByText('OUT_NAND').first()).toBeVisible();

    await page.getByLabel('Load Preset or Saved Circuit').selectOption('preset:half_adder');
    await page.getByRole('button', { name: /^OR Gate/i }).click();
    await expect(page.getByRole('button', { name: 'Remove OR1' })).toBeVisible();
    await page.getByRole('button', { name: 'Remove OR1' }).click();
    await expect(page.getByText('OR1')).toHaveCount(0);

    await page.getByRole('button', { name: /Truth Table/i }).first().click();
    await expect(page.getByRole('columnheader', { name: 'SUM' })).toBeVisible();
    await page.getByRole('button', { name: /Simulate Waveform/i }).click();
    await expect(page.getByText(/Scale:/i)).toBeVisible();

    await page.getByLabel('Load Preset or Saved Circuit').selectOption('preset:dff_clock');
    await expect(page.getByText('DFF1')).toBeVisible();
    await page.getByRole('button', { name: /Truth Table/i }).first().click();
    await expect(page.getByRole('columnheader', { name: /DFF1\(t\+1\)/i })).toBeVisible();
    await page.getByRole('button', { name: /Step Tick/i }).click();
    await page.getByRole('button', { name: /Step Tick/i }).click();

    // 5. FSM Visualizer: Dynamic Verilog-to-FSM sync + add/remove state, Step & Run All
    await page.getByRole('link', { name: 'FSM Visualizer' }).first().click();
    await expect(page).toHaveURL(/\/fsm/);
    await page.getByRole('button', { name: /Sync RTL Code/i }).click();
    await page.getByLabel('Verilog FSM RTL Source').fill(`
      module traffic_ctrl(input wire clk, rst_n, car_wait, output reg green_ok);
        localparam [1:0] S_GREEN=0, S_YELLOW=1, S_RED=2;
        reg [1:0] state, next_state;
        always @(posedge clk) if (!rst_n) state <= S_GREEN; else state <= next_state;
        always @(*) begin
          case (state)
            S_GREEN: next_state = car_wait ? S_YELLOW : S_GREEN;
            S_YELLOW: next_state = S_RED;
            S_RED: next_state = car_wait ? S_RED : S_GREEN;
          endcase
          green_ok = (state == S_GREEN);
        end
      endmodule
    `);
    await page.getByRole('button', { name: 'Apply Code to FSM' }).click();
    await expect(page.getByLabel('Edit state S_YELLOW')).toBeVisible();
    await expect(page.getByLabel('Edit state S_RED')).toBeVisible();
    await page.getByLabel('Load FSM Preset or Saved Project').selectOption('preset:detector_101');
    await page.getByPlaceholder('New state (e.g. S_ERR)').fill('S_ERR');
    await page.getByRole('button', { name: 'State', exact: true }).click();
    await expect(page.getByLabel('Edit state S_ERR')).toBeVisible();
    await page.getByRole('button', { name: '+ Add Transition' }).click();
    const removeButtons = page.getByRole('button', { name: 'Remove state' });
    await removeButtons.last().click();
    await expect(page.getByLabel('Edit state S_ERR')).toHaveCount(0);
    await page.getByRole('button', { name: 'Step', exact: true }).click();
    await expect(page.getByText(/in=1: S_IDLE→S_1/)).toBeVisible();
    await page.getByRole('button', { name: 'Run All' }).click();

    // 6. Learning Hub: Workspace Tabs, AI Doubt Tutor, Embedded LeetCode RTL Lab & Implementation, Practice Check
    await page.getByRole('link', { name: 'Learning Hub' }).first().click();
    await expect(page.getByText('Verilog Learning Path')).toBeVisible();
    await expect(page.getByText(/Learning Objectives/i)).toBeVisible();
    await expect(page.getByText(/Engineering Deep Dive/i)).toBeVisible();
    await expect(page.getByText(/AI Doubt-Clearing Tutor/i)).toBeVisible();
    await page.getByTitle(/Select Learning Hub AI/i).click();
    await expect(page.getByRole('button', { name: 'Gemini', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'DeepSeek', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'ChatGPT', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Groq/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Ollama/i })).toHaveCount(0);
    await page.getByTitle(/Select Learning Hub AI/i).click();
    await page.getByPlaceholder(/Ask any Verilog, LeetCode Lab, or general question/i).fill('What is the difference between X and Z?');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(page.getByText(/4-State Digital Logic/i).first()).toBeVisible({ timeout: 10_000 });
    await page.getByPlaceholder(/Ask any Verilog, LeetCode Lab, or general question/i).fill('truth table for a & b');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(page.getByText(/Truth Table for/i)).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /\+ Save to Notes/i }).first().click();
    await expect(page.getByText(/Saved to Notes!/i)).toBeVisible({ timeout: 10_000 });

    // Train AI custom Q&A in Learning Hub and test retrieval
    await page.getByTitle(/Train AI with custom Q&A rules/i).click();
    await page.getByPlaceholder(/Topic \/ question trigger/i).fill('active low reset rule');
    await page.getByPlaceholder(/Exact answer or engineering rule/i).fill('Always reset synchronously with !rst_n inside posedge clk.');
    await page.getByRole('button', { name: /Save Training Rule/i }).click();
    await expect(page.getByText(/Trained AI on/i)).toBeVisible({ timeout: 10_000 });
    await page.getByPlaceholder(/Ask any Verilog, LeetCode Lab, or general question/i).fill('active low reset rule');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(page.getByText(/Trained Rule — active low reset rule/i)).toBeVisible({ timeout: 10_000 });
    await page.getByTitle(/Delete trained rule/i).first().click();
    await page.getByTitle(/Train AI with custom Q&A rules/i).click();

    await page.getByRole('button', { name: /Open Hands-On LeetCode RTL Lab/i }).click();
    await expect(page.getByText(/Hands-On LeetCode RTL Lab/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'AI Coach', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Notes', exact: true }).click();
    await page.getByPlaceholder(/Jot down state diagrams/i).fill('Remember assign y = a & b');
    await page.getByRole('button', { name: /Save Note/i }).click();
    await expect(page.getByText(/Saved /i)).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Problem & Hints/i }).click();
    await page.getByRole('button', { name: /Submit Lab/i }).click();
    await expect(page.getByText(/0\/4 Passed/i)).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: /LeetCode Implementation/i }).click();
    await page.getByRole('button', { name: /Reveal Reference Implementation/i }).click();
    await page.getByRole('button', { name: /Load Implementation into Editor/i }).click();
    await page.getByRole('button', { name: /Submit Lab/i }).click();
    await expect(page.getByText(/ACCEPTED \(100%\)/i)).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: /Debug My Lab Code/i }).click();
    await expect(page.getByText(/builtin-rtl-tutor|ollama|gemini|openai/i).first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Practice Check/i }).first().click();
    await page.locator('input[name="lesson-quiz"]').nth(1).check();
    await page.getByRole('button', { name: 'Check Answer' }).click();
    await expect(page.getByText(/Correct!|Not quite\./)).toBeVisible();

    // Dedicated Learning Hub Study Notes tab (+ Detailed Reference Study Notes, Add Note & PDF Upload/Preview/Export workflow)
    await page.getByRole('button', { name: /Study Notes/i }).first().click();
    await expect(page.getByText(/Detailed Reference Study Notes:/i).first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Save Guide to My Notes/i }).click();
    await expect(page.getByText(/Saved detailed module study guide|already saved in your notes/i).first()).toBeVisible({
      timeout: 10_000,
    });
    await page.getByRole('button', { name: /Add Note/i }).click();
    await page.getByPlaceholder(/Note title/i).fill('Blocking vs Non-blocking Note');
    await page.getByPlaceholder(/Write your takeaway/i).fill('Use = in always @(*) and <= in always @(posedge clk).');
    await page.getByRole('button', { name: /Save Note/i }).click();
    await expect(page.getByText('Blocking vs Non-blocking Note').first()).toBeVisible({ timeout: 10_000 });

    const samplePdfStr =
      '%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj\n4 0 obj << /Length 44 >> stream\nBT /F1 12 Tf 1 0 0 1 50 700 Tm (FSM State Rule) Tj ET\nendstream endobj\nxref\n0 5\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000180 00000 n \ntrailer << /Size 5 /Root 1 0 R >>\nstartxref\n274\n%%EOF\n';
    const samplePdfBytes = (
      globalThis as unknown as { Buffer: { from: (s: string, enc: string) => never } }
    ).Buffer.from(samplePdfStr, 'utf-8');
    await page.getByLabel('Upload PDF to Study Notes').setInputFiles({
      name: 'fsm_handout.pdf',
      mimeType: 'application/pdf',
      buffer: samplePdfBytes,
    });
    await expect(page.getByText('fsm_handout.pdf').first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Save Note/i }).click();
    await expect(page.getByText('FSM State Rule').first()).toBeVisible({ timeout: 10_000 });
    await page.getByTitle('Preview PDF').first().click();
    await expect(page.getByText(/Close Preview/i)).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Close Preview/i }).click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /Export PDF/i }).click();
    const dl = await downloadPromise;
    expect(dl.suggestedFilename()).toContain('.pdf');

    // 7. Challenges Hub (LeetCode features & Reference Implementation) & Settings (Simulator Target OS Switcher)
    await page.getByRole('link', { name: 'Challenges' }).first().click();
    await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Toggle Bookmark' }).click();
    await page.getByRole('button', { name: 'Notes', exact: true }).click();
    await expect(page.getByPlaceholder(/Jot down state diagrams/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /\+ Add PDF/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Export PDF/i })).toBeVisible();
    await page.getByRole('button', { name: 'Add Note' }).click();
    await page.getByPlaceholder(/Note title/i).fill('AND gate edge check');
    await page.getByRole('button', { name: /Save Added Note/i }).click();
    await expect(page.getByText('AND gate edge check').first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Description', exact: true }).click();
    await page.getByRole('button', { name: /Reveal Hint 1/i }).click();
    await expect(page.getByText(/Hint 1:/i)).toBeVisible();
    await page.getByRole('button', { name: /Run Sample/i }).click();
    await expect(page.getByText(/SAMPLE COMPLETED/i)).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: /Submit & Evaluate/i }).click();
    await expect(page.getByText(/0\/4 test cases/i)).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: /Submissions \(/i }).click();
    await expect(page.getByRole('button', { name: /Restore Code into Editor/i }).first()).toBeVisible();
    await page.getByRole('button', { name: /^Editorial$/i }).click();
    await expect(page.getByText(/Step-by-Step Architecture/i)).toBeVisible();
    await page.getByRole('button', { name: /Reveal Reference Implementation/i }).click();
    await expect(page.getByRole('button', { name: /Load Implementation into Editor/i })).toBeVisible();
    await page.getByRole('button', { name: /Load Implementation into Editor/i }).click();
    await expect(page.locator('.monaco-editor')).toContainText('assign y', { timeout: 10_000 });
    await page.getByRole('button', { name: /Submit & Evaluate/i }).click();
    await expect(page.getByText(/4\/4 test cases/i)).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: /Submissions \(/i }).click();
    await expect(page.getByRole('button', { name: /Inspect Waveform/i }).first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Inspect Waveform/i }).first().click();
    await expect(page.getByRole('button', { name: 'Zoom In' }).first()).toBeVisible({ timeout: 10_000 });

    // Mobile responsive navigation drawer toggle check
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileToggle = page.locator('header button[aria-expanded]').first();
    await expect(mobileToggle).toHaveAttribute('aria-expanded', 'false');
    await mobileToggle.click();
    await expect(mobileToggle).toHaveAttribute('aria-expanded', 'true');
    await mobileToggle.click();
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.locator('a[href="/settings"]').first().click();
    await expect(page.getByText('Account & Workspace Settings')).toBeVisible();
    await expect(page.getByText(/HDL Simulator Target OS/i)).toBeVisible();
    await page.getByRole('button', { name: /Switch Simulator OS/i }).click();
    await expect(page.getByText(/Simulator OS switched cleanly/i)).toBeVisible({ timeout: 10_000 });

    // 8. Clean up the ephemeral test project created in Step 2
    await page.getByRole('link', { name: 'Projects' }).first().click();
    const projCard = page.locator('div', { hasText: ephemeralProjName }).filter({ has: page.getByTitle('Delete') }).last();
    await projCard.getByTitle('Delete').click();
    await page.getByRole('button', { name: 'Delete Permanently' }).click();
    await expect(page.getByText(`Deleted "${ephemeralProjName}".`)).toBeVisible();

    expect(failedResponses).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('verifies Dashboard 3D background, AI Auto-Fix direct code repair, and Owner Remote Access control', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      consoleErrors.push(err.message);
    });

    // 1. Dashboard Full-Page 3D Silicon Background (no boxed 3D stage) + Main Host Owner Remote Access Panel
    await page.goto('/dashboard');
    const bgCanvas = page.locator('[data-testid="dashboard-3d-background"] canvas');
    await expect(bgCanvas).toBeVisible();
    const box = await bgCanvas.boundingBox();
    expect(box && box.width > 300 && box.height > 200).toBeTruthy();
    await expect(page.getByTestId('dashboard-3d-chip-stage')).toHaveCount(0);

    await expect(page.getByTestId('owner-remote-access-panel')).toBeVisible();
    await expect(page.getByText('MAIN HOST OWNER')).toBeVisible();

    // 2. Create standalone or quick RTL project, paste broken Verilog with sign/syntax typos, and click Auto-Fix
    await page.getByRole('link', { name: 'RTL Playground' }).first().click();
    await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15_000 });

    const brokenCode = [
      '`timescale 1ns/1ps',
      'module sign_ai_e2e(',
      '  input [7:0] temp,',
      '  input en,',
      '  output wire cold,',
      ');',
      '  always @(*) begin',
      "    if (en = 1'b1) begin",
      '      if (temp =< -5)',
      "        cold = 1'b1;",
      '      else',
      "        cold = 1'b0",
      '    end else begin',
      "      cold = 1'b0;",
      '    end',
      '  end',
      'endmodule',
      '',
    ].join('\n');

    await page.locator('.monaco-editor .view-lines').first().click();
    await page.keyboard.press('Control+A');
    await page.keyboard.insertText(brokenCode);
    await expect(page.locator('.monaco-editor')).toContainText('temp =< -5', { timeout: 5_000 });

    await page.getByRole('button', { name: /Debug Assistant/i }).click();
    await page.getByPlaceholder(/Ask AI to debug or edit/i).fill('correcting sign errors');
    await page.getByRole('button', { name: 'Ask AI', exact: true }).click();

    await expect(page.getByRole('button', { name: /Re-Run Simulation/i })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.monaco-editor')).toContainText('signed [7:0] temp');
    await expect(page.locator('.monaco-editor')).toContainText('temp <= -5');
    await expect(page.locator('.monaco-editor')).toContainText('output reg cold');

    await page.getByRole('button', { name: /Re-Run Simulation/i }).click();
    await expect(page.getByText(/COMPILED \/ TESTBENCH NEEDED/i)).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(page.getByText('Editor cleared successfully.')).toBeVisible();

    // 3. Verify simulated remote laptop arrives blocked when Cf-Connecting-Ip / tunnel host is present
    const remoteRes = await request.get('/api/access/status', {
      headers: {
        'Cf-Connecting-Ip': '203.0.113.99',
        'X-Forwarded-Host': 'remote-e2e-check.trycloudflare.com',
        'X-Vidora-Device-Id': 'e2e-remote-check01',
      },
    });
    expect(remoteRes.ok()).toBeTruthy();
    const remoteBody = await remoteRes.json();
    expect(remoteBody.isOwnerHost).toBe(false);
    expect(remoteBody.allowed).toBe(false);

    // Clean up test device record as Owner on localhost
    await request.post('/api/access/devices/e2e-remote-check01/decision', {
      data: { action: 'remove' },
    });

    expect(consoleErrors).toEqual([]);
  });

  test('switches from full_adder.v to tb_full_adder.v via Switch & Auto-Fix and fixes missing begin/syntax errors', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      consoleErrors.push(err.message);
    });

    const createRes = await request.post('/api/projects', {
      data: {
        name: 'E2E_CrossFile_AutoFix',
        project_type: 'rtl',
        top_module: 'tb_full_adder',
        language_standard: '2005',
        files: [
          {
            path: 'full_adder.v',
            language: 'verilog',
            is_entrypoint: false,
            content: [
              '`timescale 1ns/1ps',
              'module full_adder(',
              '  input wire a,',
              '  input wire b,',
              '  input wire cin,',
              '  output wire sum,',
              '  output wire cout',
              ');',
              '  assign sum = a ^ b ^ cin;',
              '  assign cout = (a & b) | (cin & (a ^ b));',
              'endmodule',
              '',
            ].join('\n'),
          },
          {
            path: 'tb_full_adder.v',
            language: 'verilog',
            is_entrypoint: true,
            content: [
              '`timescale 1ns/1ps',
              'module tb_full_adder;',
              '  reg a, b, cin;',
              '  wire sum, cout;',
              '  integer i;',
              '  full_adder dut(.a(a), .b(b), .cin(cin), .sum(sum), .cout(cout));',
              '  initial begin',
              '    $dumpfile("dump.vcd");',
              '    $dumpvars(0, tb_full_adder);',
              '    for (i = 0; i < 8; i = i + 1)',
              '      {a, b, cin} = i;',
              '      #10;',
              '    end',
              '    $finish;',
              '  end',
              'endmodule',
              '',
            ].join('\n'),
          },
        ],
      },
    });
    expect(createRes.ok()).toBeTruthy();
    const created = await createRes.json();

    try {
      await page.goto(`/playground/${created.id}`);
      await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15_000 });

      // Stay on full_adder.v (sorted first) and compile so error triggers in tb_full_adder.v
      await page.locator('button:has-text("full_adder.v")').first().click();
      await page.getByRole('button', { name: 'Compile', exact: true }).click();
      await expect(page.getByText(/COMPILE_ERROR/i)).toBeVisible({ timeout: 20_000 });

      await page.getByRole('button', { name: /Debug Assistant/i }).click();
      const switchFixBtn = page.getByRole('button', { name: 'Switch & Auto-Fix tb_full_adder.v' });
      await expect(switchFixBtn).toBeVisible({ timeout: 10_000 });
      await switchFixBtn.click();

      // Editor switches to tb_full_adder.v and runs Auto-Fix cleanly
      await expect(page.getByRole('button', { name: 'Auto-Fix tb_full_adder.v' })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('button', { name: /Re-Run Simulation/i })).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('.monaco-editor')).toContainText('for (i = 0; i < 8; i = i + 1) begin');

      await page.getByRole('button', { name: /Re-Run Simulation/i }).click();
      await expect(page.getByText(/COMPLETED/i)).toBeVisible({ timeout: 20_000 });
      expect(consoleErrors).toEqual([]);
    } finally {
      await request.delete(`/api/projects/${created.id}`).catch(() => {});
    }
  });

  test('verifies blank Playground startup, custom Verilog compile/sim without templates, complete Reset persistence isolation, and saved project switching', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      consoleErrors.push(err.message);
    });

    const getEditorText = async () =>
      (await page.locator('.monaco-editor .view-lines').first().innerText()).replace(/[\u00a0\s]+/g, '');

    // 1-2. Open /playground directly -> verify completely blank editor with no forced template
    await page.goto('/playground');
    await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByLabel('Active Project')).toHaveValue('');
    expect(await getEditorText()).toBe('');

    // 3-4. Enter a basic custom AND gate module without selecting any template and Compile
    const andGateCode = [
      'module and_gate(input a, input b, output y);',
      '  assign y = a & b;',
      'endmodule',
      '',
    ].join('\n');
    await page.locator('.monaco-editor .view-lines').first().click();
    await page.keyboard.insertText(andGateCode);
    await expect(page.locator('.monaco-editor')).toContainText('module and_gate');
    await page.getByRole('button', { name: 'Compile', exact: true }).click();
    await expect(page.getByText(/\[Compile\] SUCCEEDED/i)).toBeVisible({ timeout: 20_000 });

    // Running Simulation on DUT-only code honestly explains a testbench is needed
    await page.getByRole('button', { name: 'Run Simulation', exact: true }).click();
    await expect(page.getByText(/COMPILED \/ TESTBENCH NEEDED/i)).toBeVisible({ timeout: 20_000 });

    // 5-6. Replace with custom multi-module design + testbench and Run Simulation
    const multiModAndTb = [
      '`timescale 1ns/1ps',
      'module inv_gate(input a, output y); assign y = ~a; endmodule',
      'module buf_chain(input a, output y);',
      '  wire mid;',
      '  inv_gate u1(.a(a), .y(mid));',
      '  inv_gate u2(.a(mid), .y(y));',
      'endmodule',
      'module tb_buf;',
      '  reg a = 0; wire y;',
      '  buf_chain dut(.a(a), .y(y));',
      '  initial begin',
      '    $dumpfile("dump.vcd");',
      '    $dumpvars(0, tb_buf);',
      '    #5 a = 1; #5 $display("OUT=%b", y); #5 $finish;',
      '  end',
      'endmodule',
      '',
    ].join('\n');
    await page.locator('.monaco-editor .view-lines').first().click();
    await page.keyboard.press('Control+A');
    await page.keyboard.insertText(multiModAndTb);
    await page.getByRole('button', { name: 'Run Simulation', exact: true }).click();
    await expect(page.getByText(/COMPLETED/i)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'CSV', exact: true })).toBeVisible();

    // 7-9. Click Reset -> confirm editor is empty, notice displays, waveform cleared, and stays empty after reload
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(page.getByText('Editor cleared successfully.')).toBeVisible();
    await expect(page.getByText(/\[Reset\] Editor cleared successfully\./)).toBeVisible();
    expect(await getEditorText()).toBe('');

    await page.reload();
    await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15_000 });
    expect(await getEditorText()).toBe('');

    // 14. Test invalid Verilog -> confirm real compiler error displays
    await page.locator('.monaco-editor .view-lines').first().click();
    await page.keyboard.insertText('module broken(input a, output y); assign y = a & ; endmodule\n');
    await page.getByRole('button', { name: 'Compile', exact: true }).click();
    await expect(page.getByText(/COMPILE_ERROR/i)).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    expect(await getEditorText()).toBe('');

    // 10-13. Create two distinct saved projects, test Reset doesn't delete saved code, test switching
    const alphaRes = await request.post('/api/projects', {
      data: {
        name: 'E2E_Alpha_Mux',
        project_type: 'rtl',
        top_module: 'alpha_mux',
        language_standard: '2005',
        files: [
          {
            path: 'alpha_mux.v',
            language: 'verilog',
            is_entrypoint: true,
            content: 'module alpha_mux(input a, b, sel, output y); assign y = sel ? b : a; endmodule\n',
          },
        ],
      },
    });
    const betaRes = await request.post('/api/projects', {
      data: {
        name: 'E2E_Beta_XOR',
        project_type: 'rtl',
        top_module: 'beta_xor',
        language_standard: '2005',
        files: [
          {
            path: 'beta_xor.v',
            language: 'verilog',
            is_entrypoint: true,
            content: 'module beta_xor(input x, y, output z); assign z = x ^ y; endmodule\n',
          },
        ],
      },
    });
    expect(alphaRes.ok() && betaRes.ok()).toBeTruthy();
    const alpha = await alphaRes.json();
    const beta = await betaRes.json();

    try {
      await page.goto(`/playground/${alpha.id}`);
      await expect(page.locator('.monaco-editor')).toContainText('module alpha_mux', { timeout: 15_000 });

      // Reset on saved project clears editor visually without deleting saved code on server
      await page.getByRole('button', { name: 'Reset', exact: true }).click();
      await expect(page.getByText('Editor cleared successfully.')).toBeVisible();
      expect(await getEditorText()).toBe('');

      // Revert to Saved explicitly restores it, and reload keeps DB intact
      await page.getByRole('button', { name: /Revert to Saved/i }).click();
      await expect(page.locator('.monaco-editor')).toContainText('module alpha_mux');

      await page.getByRole('button', { name: 'Reset', exact: true }).click();
      await page.reload();
      await expect(page.locator('.monaco-editor')).toContainText('module alpha_mux', { timeout: 15_000 });

      // Switch between two saved projects cleanly
      await page.getByLabel('Active Project').selectOption(beta.id);
      await expect(page.locator('.monaco-editor')).toContainText('module beta_xor', { timeout: 15_000 });
      await expect(page.locator('.monaco-editor')).not.toContainText('alpha_mux');

      await page.getByLabel('Active Project').selectOption(alpha.id);
      await expect(page.locator('.monaco-editor')).toContainText('module alpha_mux', { timeout: 15_000 });
      await expect(page.locator('.monaco-editor')).not.toContainText('beta_xor');

      // 15. Verify corner ZIP Export in Saved Project AND Blank Workspace + Blank Project template option
      const exportBtn = page.getByRole('button', { name: 'Export Project ZIP' });
      await expect(exportBtn).toBeVisible();
      const [savedDownload] = await Promise.all([page.waitForEvent('download'), exportBtn.click()]);
      const savedStream = await savedDownload.createReadStream();
      const savedParts: Uint8Array[] = [];
      for await (const chunk of savedStream) {
        savedParts.push(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
      }
      const savedZip = await JSZip.loadAsync(await new Blob(savedParts as BlobPart[]).arrayBuffer());
      expect(savedZip.file('vidora.project.json')).not.toBeNull();
      expect(savedZip.file('config/project.settings.json')).not.toBeNull();
      const alphaContent = await savedZip.file('alpha_mux.v')?.async('string');
      expect(alphaContent).toContain('module alpha_mux');

      // Also test Blank Project option in New Project template selector creates an empty project
      await page.getByRole('button', { name: 'New Project', exact: true }).click();
      await expect(page.getByLabel('Starter Content (Optional)')).toContainText('Blank Project');
      await expect(page.getByLabel('Starter Content (Optional)')).toHaveValue('blank');
      await page.getByPlaceholder('e.g. Custom ALU Design').fill('E2E_Blank_Scratch');
      await page.getByRole('button', { name: 'Create Project' }).click();
      await expect(page.getByRole('button', { name: 'main.v' }).first()).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('.monaco-editor')).not.toContainText('alpha_mux');
      expect(await getEditorText()).toBe('');
      const createdBlankId = page.url().split('/playground/')[1] || '';

      // Clean up blank created project
      if (createdBlankId) {
        await request.delete(`/api/projects/${createdBlankId}`).catch(() => {});
      }

      // Switch to Blank RTL Workspace and verify bottom-left Export Project ZIP works with nested folder structure
      await page.goto('/playground');
      await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15_000 });
      await expect(exportBtn).toBeVisible();
      await page.getByRole('button', { name: 'New File' }).click();
      await page.getByPlaceholder('module.v').fill('rtl/custom_gate.v');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await page.locator('.monaco-editor .view-lines').first().click();
      await page.keyboard.insertText('module custom_gate(input a, output y); assign y = ~a; endmodule\n');

      const [blankDownload] = await Promise.all([page.waitForEvent('download'), exportBtn.click()]);
      const blankStream = await blankDownload.createReadStream();
      const blankParts: Uint8Array[] = [];
      for await (const chunk of blankStream) {
        blankParts.push(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
      }
      const blankZip = await JSZip.loadAsync(await new Blob(blankParts as BlobPart[]).arrayBuffer());
      expect(blankZip.file('vidora.project.json')).not.toBeNull();
      expect(blankZip.file('config/project.settings.json')).not.toBeNull();
      const nestedCode = await blankZip.file('rtl/custom_gate.v')?.async('string');
      expect(nestedCode).toContain('module custom_gate');

      expect(consoleErrors).toEqual([]);
    } finally {
      await request.delete(`/api/projects/${alpha.id}`).catch(() => {});
      await request.delete(`/api/projects/${beta.id}`).catch(() => {});
    }
  });
});
