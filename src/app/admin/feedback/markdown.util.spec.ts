import { SecurityContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';
import { renderFeedbackBody } from './markdown.util';
import { FEEDBACK_LONG_WORD_CHARS } from '../../feedback/feedback-limits';

/** Convenience: most cases only care about the rendered text flow. */
const html = (src: string) => renderFeedbackBody(src).html;

describe('renderFeedbackBody', () => {
  it('wraps plain text in a paragraph', () => {
    expect(html('hello world')).toBe('<p>hello world</p>');
  });

  it('joins soft line breaks with <br> inside a paragraph', () => {
    expect(html('line one\nline two')).toBe('<p>line one<br>line two</p>');
  });

  it('splits paragraphs on a blank line', () => {
    expect(html('a\n\nb')).toBe('<p>a</p><p>b</p>');
  });

  it('renders unordered lists', () => {
    expect(html('- one\n- two')).toBe('<ul><li>one</li><li>two</li></ul>');
  });

  it('renders ordered lists', () => {
    expect(html('1. one\n2. two')).toBe('<ol><li>one</li><li>two</li></ol>');
  });

  it('keeps the number an ordered list starts with, also in the sanitized DOM', () => {
    expect(html('2. yes')).toBe('<ol start="2"><li>yes</li></ol>');
    expect(html('1. a\n\n2. b')).toBe('<ol><li>a</li></ol><ol start="2"><li>b</li></ol>');
    const safe = TestBed.inject(DomSanitizer).sanitize(SecurityContext.HTML, html('24. Dezember'));
    expect(safe).toContain('start="24"');
  });

  it('keeps links whole when the line carries more underscores or a second link', () => {
    const a = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
    expect(html('[x](https://a.b) and snake_case')).toBe(`<p>${a('https://a.b', 'x')} and snake_case</p>`);
    expect(html('[x](https://a.b) [y](https://c.d/_e_/f)')).toBe(`<p>${a('https://a.b', 'x')} ${a('https://c.d/_e_/f', 'y')}</p>`);
    expect(html('[**x** _y_](https://a.b)')).toBe(`<p>${a('https://a.b', '<strong>x</strong> <em>y</em>')}</p>`);
  });

  it('renders headings at h3–h5', () => {
    expect(html('# H')).toBe('<h3>H</h3>');
    expect(html('### H')).toBe('<h5>H</h5>');
  });

  it('renders bold, italic and inline code', () => {
    expect(html('**b** and *i* and `c`')).toBe(
      '<p><strong>b</strong> and <em>i</em> and <code>c</code></p>',
    );
  });

  it('renders http(s) links only', () => {
    expect(html('[x](https://a.b)')).toBe(
      '<p><a href="https://a.b" target="_blank" rel="noopener noreferrer">x</a></p>',
    );
    // javascript: scheme is rejected and left as literal text
    expect(html('[x](javascript:alert(1))')).toBe('<p>[x](javascript:alert(1))</p>');
  });

  it('escapes HTML so raw markup cannot reach the DOM', () => {
    expect(html('<img src=x onerror=alert(1)>')).toBe(
      '<p>&lt;img src=x onerror=alert(1)&gt;</p>',
    );
  });

  it('escapes HTML inside inline code', () => {
    expect(html('`<b>`')).toBe('<p><code>&lt;b&gt;</code></p>');
  });

  it('renders blockquotes', () => {
    expect(html('> quoted')).toBe('<blockquote>quoted</blockquote>');
  });

  it('handles empty / nullish input', () => {
    expect(renderFeedbackBody('')).toEqual({ html: '', images: [] });
    expect(renderFeedbackBody(undefined as unknown as string)).toEqual({ html: '', images: [] });
  });

  // ── Images: lifted out of the flow (feedback a660536a) ────────────────────
  describe('images', () => {
    it('never emits an <img> into the HTML', () => {
      expect(html('![shot](https://a.b/x.png)')).not.toContain('<img');
    });

    it('collects trusted images (https and data:image URIs) instead', () => {
      expect(renderFeedbackBody('![shot](https://a.b/x.png)')).toEqual({
        html: '',
        images: [{ src: 'https://a.b/x.png', alt: 'shot' }],
      });
      const data = 'data:image/jpeg;base64,/9j/4AAQ';
      expect(renderFeedbackBody(`![](${data})`)).toEqual({
        html: '',
        images: [{ src: data, alt: '' }],
      });
    });

    it('keeps the src raw so it survives a property binding', () => {
      // An escaped `&amp;` would break a signed URL fed to [src].
      const src = 'https://a.b/x.png?token=1&sig=2';
      expect(renderFeedbackBody(`![](${src})`).images).toEqual([{ src, alt: '' }]);
    });

    it('pulls an image out of the middle of a text run, keeping the rest', () => {
      const out = renderFeedbackBody('a ![p](https://a.b/x.png) *b*');
      expect(out.html).toBe('<p>a  <em>b</em></p>');
      expect(out.images).toEqual([{ src: 'https://a.b/x.png', alt: 'p' }]);
    });

    it('collects several images in source order, across paragraphs', () => {
      const out = renderFeedbackBody(
        'intro\n\n![one](https://a.b/1.png)\n\n![two](https://a.b/2.png)',
      );
      expect(out.html).toBe('<p>intro</p>');
      expect(out.images.map((i) => i.alt)).toEqual(['one', 'two']);
    });

    it('drops the block an image leaves empty — no stray <p>/<li>', () => {
      expect(html('![a](https://a.b/1.png)')).toBe('');
      expect(html('- ![a](https://a.b/1.png)\n- text')).toBe('<ul><li>text</li></ul>');
      expect(html('> ![a](https://a.b/1.png)')).toBe('');
      expect(html('# ![a](https://a.b/1.png)')).toBe('');
    });

    it('rejects untrusted image schemes — no <img>, nothing collected', () => {
      // A non-image data: URI and a javascript: URI are refused by *both* the
      // image and link passes, so they survive as literal text.
      expect(renderFeedbackBody('![x](data:text/html;base64,PHNjcmlwdD4=)')).toEqual({
        html: '<p>![x](data:text/html;base64,PHNjcmlwdD4=)</p>',
        images: [],
      });
      expect(renderFeedbackBody('![x](javascript:alert(1))')).toEqual({
        html: '<p>![x](javascript:alert(1))</p>',
        images: [],
      });
      // An http (non-TLS) src is rejected as an image; the remaining [x](http://…)
      // is still a valid link, so it degrades to a link.
      const out = renderFeedbackBody('![x](http://a.b/x.png)');
      expect(out.images).toEqual([]);
      expect(out.html).toBe(
        '<p>!<a href="http://a.b/x.png" target="_blank" rel="noopener noreferrer">x</a></p>',
      );
    });

    it('leaves image markup inside inline code alone', () => {
      const out = renderFeedbackBody('`![a](https://a.b/1.png)`');
      expect(out.images).toEqual([]);
      expect(out.html).toBe('<p><code>![a](https://a.b/1.png)</code></p>');
    });

    it('returns a stable reference for the same body (memoised)', () => {
      const src = 'memo ![a](https://a.b/memo.png)';
      expect(renderFeedbackBody(src)).toBe(renderFeedbackBody(src));
    });
  });

  /**
   * Bare URLs (admin feedback 85cfb5ca: "IM Feedback Panel wenn da links sind
   * diese bitte auch als Links markieren!"). Nobody writing feedback types
   * `[text](url)` — they paste the URL, and a pasted URL has to end up as a
   * real anchor without becoming a second way to smuggle markup in.
   */
  describe('bare URLs', () => {
    const anchor = (href: string, text = href) =>
      `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;

    it('links a pasted https and http URL', () => {
      expect(html('https://a.example/x')).toBe(`<p>${anchor('https://a.example/x')}</p>`);
      expect(html('http://a.example/x')).toBe(`<p>${anchor('http://a.example/x')}</p>`);
    });

    it('gives a scheme-less www host https, but shows the text as typed', () => {
      expect(html('www.foo.test')).toBe(`<p>${anchor('https://www.foo.test', 'www.foo.test')}</p>`);
    });

    it('leaves the punctuation after a URL outside the link', () => {
      expect(html('Siehe https://a.example/x. Danke')).toBe(
        `<p>Siehe ${anchor('https://a.example/x')}. Danke</p>`,
      );
      expect(html('(https://a.example/x)')).toBe(`<p>(${anchor('https://a.example/x')})</p>`);
    });

    it('keeps brackets that balance — they belong to the URL', () => {
      const url = 'https://a.example/Foo_(bar)';
      expect(html(url)).toBe(`<p>${anchor(url)}</p>`);
    });

    it('does not read an underscore inside a pasted URL as emphasis', () => {
      const url = 'https://a.example/_a_b_';
      const out = html(url);
      expect(out).toBe(`<p>${anchor(url)}</p>`);
      expect(out).not.toContain('<em>');
    });

    it('survives being wrapped in bold', () => {
      expect(html('**https://a.example/x**')).toBe(
        `<p><strong>${anchor('https://a.example/x')}</strong></p>`,
      );
    });

    it('never double-links an explicit [text](url)', () => {
      const url = 'https://a.example/x';
      expect(html(`[click](${url})`)).toBe(`<p>${anchor(url, 'click')}</p>`);
      // Not even when the link TEXT is that same URL — anchors must not nest.
      const out = html(`[${url}](${url})`);
      expect(out).toBe(`<p>${anchor(url)}</p>`);
      expect(out.match(/<a /g)?.length).toBe(1);
    });

    it('leaves a URL inside inline code as code', () => {
      expect(html('`https://a.example/x`')).toBe('<p><code>https://a.example/x</code></p>');
      expect(html('use `www.foo.test` here')).toBe('<p>use <code>www.foo.test</code> here</p>');
    });

    it('does not touch image markup — src and alt are still lifted out verbatim', () => {
      const src = 'https://a.example/x.png';
      expect(renderFeedbackBody(`![${src}](${src})`)).toEqual({
        html: '',
        images: [{ src, alt: src }],
      });
    });

    it('links a URL sitting next to an image in the same run', () => {
      const out = renderFeedbackBody('see https://a.example/x ![p](https://a.example/1.png)');
      expect(out.html).toBe(`<p>see ${anchor('https://a.example/x')} </p>`);
      expect(out.images).toEqual([{ src: 'https://a.example/1.png', alt: 'p' }]);
    });

    it('leaves a host with neither scheme nor www alone', () => {
      expect(html('markdown.util.ts is the file')).toBe('<p>markdown.util.ts is the file</p>');
      expect(html('user@www.foo.test')).toBe('<p>user@www.foo.test</p>');
    });

    it('links http(s) only — other schemes stay literal text', () => {
      expect(html('ftp://a.example/x')).toBe('<p>ftp://a.example/x</p>');
      expect(html('javascript:alert(1)')).toBe('<p>javascript:alert(1)</p>');
    });

    it('keeps a query string intact and escaped in href and text alike', () => {
      const escaped = 'https://a.example/x?a=1&amp;b=2';
      expect(html('https://a.example/x?a=1&b=2')).toBe(`<p>${anchor(escaped)}</p>`);
    });

    it('cannot break out of the href it builds', () => {
      const out = html('https://a.example/"><script>alert(1)</script>');
      expect(out).not.toContain('<script');
      expect(out).toContain('&lt;script&gt;');
    });

    it('marks a runaway URL like any other runaway token, inside the link', () => {
      const url = `https://a.example/${'p'.repeat(FEEDBACK_LONG_WORD_CHARS)}`;
      const marked = `<span class="sc-longword">${url}</span>`;
      expect(html(url)).toBe(`<p>${anchor(url, marked)}</p>`);
    });

    it('links every URL in a list', () => {
      const one = anchor('https://a.example/1');
      const two = anchor('https://a.example/2');
      expect(html('- https://a.example/1\n- https://a.example/2')).toBe(
        `<ul><li>${one}</li><li>${two}</li></ul>`,
      );
    });
  });

  /**
   * The 9.800-character "aaaa…" topic (admin feedback 0a0fad31). Breaking such a
   * run mid-word turns one message into a wall of full-width lines; marking it
   * lets the CSS keep it on one line and let it overflow its own box instead.
   */
  describe('runaway words', () => {
    const long = 'a'.repeat(FEEDBACK_LONG_WORD_CHARS);

    it('marks a word at the threshold and leaves the one below it alone', () => {
      expect(html('a'.repeat(FEEDBACK_LONG_WORD_CHARS - 1))).toBe(
        `<p>${'a'.repeat(FEEDBACK_LONG_WORD_CHARS - 1)}</p>`,
      );
      expect(html(long)).toBe(`<p><span class="sc-longword">${long}</span></p>`);
    });

    it('marks only the runaway token, not the sentence around it', () => {
      expect(html(`before ${long} after`)).toBe(
        `<p>before <span class="sc-longword">${long}</span> after</p>`,
      );
    });

    it('marks a runaway token inside a list item and a heading too', () => {
      expect(html(`- ${long}`)).toBe(`<ul><li><span class="sc-longword">${long}</span></li></ul>`);
      expect(html(`# ${long}`)).toBe(`<h3><span class="sc-longword">${long}</span></h3>`);
    });

    it('never reaches inside a tag it emitted itself', () => {
      // The href is longer than the threshold; only the link TEXT could be marked.
      const url = `https://example.com/${'p'.repeat(FEEDBACK_LONG_WORD_CHARS)}`;
      const out = html(`[click me](${url})`);
      expect(out).toBe(
        `<p><a href="${url}" target="_blank" rel="noopener noreferrer">click me</a></p>`,
      );
      expect(out).not.toContain('sc-longword');
    });

    it('marks the escaped form, so no raw markup rides in on a long token', () => {
      const out = html(`<script>${'x'.repeat(FEEDBACK_LONG_WORD_CHARS)}`);
      expect(out).not.toContain('<script>');
      expect(out).toContain('&lt;script&gt;');
      expect(out.match(/<span class="sc-longword">/g)?.length).toBe(1);
    });

    it('puts the actual 9.800-character wall into a single span', () => {
      const wall = 'a'.repeat(9800);
      expect(html(wall)).toBe(`<p><span class="sc-longword">${wall}</span></p>`);
    });
  });
});
