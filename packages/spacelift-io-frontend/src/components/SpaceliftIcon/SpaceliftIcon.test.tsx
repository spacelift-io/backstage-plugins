import { render } from '@testing-library/react';
import { SpaceliftIcon } from './SpaceliftIcon';

describe('SpaceliftIcon', () => {
  it('renders the Spacelift SVG icon', () => {
    const { container } = render(<SpaceliftIcon />);
    const svg = container.querySelector('svg');
    expect(svg).toBeInTheDocument();
    expect(svg).toHaveAttribute('viewBox', '0 0 32 27');
  });
});
