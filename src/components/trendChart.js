export function renderMonthlyTrendChart(container, trendData) {
  const d3 = globalThis.d3;
  if (!container || !trendData || !d3) return;

  const { days, summary } = trendData;
  container.innerHTML = '';

  const header = document.createElement('div');
  header.className = 'trend-header';
  header.innerHTML = `
    <div>
      <h3>Monthly Attendance Trend</h3>
      <p>Tỉ lệ Có mặt vs. Vắng trong 30 ngày gần nhất (${summary.recordedDays} ngày có dữ liệu)</p>
    </div>
    <div class="trend-kpis">
      <span class="trend-kpi present">✓ Có mặt: <b>${summary.avgPresentRate}%</b> (${summary.totalPresent})</span>
      <span class="trend-kpi absent">✕ Vắng: <b>${summary.avgAbsentRate}%</b> (${summary.totalAbsent})</span>
    </div>
  `;
  container.appendChild(header);

  const legend = document.createElement('div');
  legend.className = 'trend-legend';
  legend.innerHTML = `
    <span><i class="dot present"></i> Có mặt (%)</span>
    <span><i class="dot absent"></i> Vắng (%)</span>
    <span><i class="dot line"></i> Xu hướng tỉ lệ có mặt</span>
    <span class="trend-muted"><i class="dot no-data"></i> Chưa có dữ liệu</span>
  `;
  container.appendChild(legend);

  const chartWrap = document.createElement('div');
  chartWrap.className = 'trend-svg-wrap';
  container.appendChild(chartWrap);

  const tooltip = document.createElement('div');
  tooltip.className = 'trend-tooltip';
  tooltip.hidden = true;
  chartWrap.appendChild(tooltip);

  const width = 760;
  const height = 220;
  const margin = { top: 14, right: 14, bottom: 28, left: 38 };
  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;

  const svg = d3
    .select(chartWrap)
    .append('svg')
    .attr('viewBox', `0 0 ${width} ${height}`)
    .attr('class', 'trend-svg')
    .attr('role', 'img')
    .attr('aria-label', 'Biểu đồ xu hướng điểm danh 30 ngày gần nhất');

  const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

  const x = d3
    .scaleBand()
    .domain(days.map((d) => d.dateKey))
    .range([0, innerWidth])
    .padding(0.28);

  const y = d3.scaleLinear().domain([0, 100]).range([innerHeight, 0]);

  // Horizontal gridlines
  const yTicks = [0, 25, 50, 75, 100];
  g.selectAll('.trend-grid')
    .data(yTicks)
    .join('line')
    .attr('class', 'trend-grid')
    .attr('x1', 0)
    .attr('x2', innerWidth)
    .attr('y1', (d) => y(d))
    .attr('y2', (d) => y(d));

  // Y Axis
  const yAxis = d3
    .axisLeft(y)
    .tickValues(yTicks)
    .tickSize(0)
    .tickFormat((d) => `${d}%`);
  g.append('g').attr('class', 'trend-axis trend-y-axis').call(yAxis).select('.domain').remove();

  // X Axis (show every 5th day + last day so labels never collide)
  const tickIndices = new Set([0, 5, 10, 15, 20, 25, days.length - 1]);
  const xAxis = d3
    .axisBottom(x)
    .tickValues(days.filter((_, idx) => tickIndices.has(idx)).map((d) => d.dateKey))
    .tickSize(0)
    .tickFormat((key) => {
      const found = days.find((d) => d.dateKey === key);
      return found ? found.label : key;
    });
  g.append('g')
    .attr('class', 'trend-axis trend-x-axis')
    .attr('transform', `translate(0,${innerHeight})`)
    .call(xAxis);

  // Placeholder tracks for empty days
  g.selectAll('.bar-track')
    .data(days)
    .join('rect')
    .attr('class', 'bar-track')
    .attr('x', (d) => x(d.dateKey))
    .attr('y', y(100))
    .attr('width', x.bandwidth())
    .attr('height', innerHeight)
    .attr('rx', 4);

  const recorded = days.filter((d) => d.hasData);

  // Present ratio segment (bottom)
  g.selectAll('.bar-present')
    .data(recorded)
    .join('rect')
    .attr('class', 'bar-present')
    .attr('x', (d) => x(d.dateKey))
    .attr('y', (d) => y(d.presentRate))
    .attr('width', x.bandwidth())
    .attr('height', (d) => Math.max(0, innerHeight - y(d.presentRate)))
    .attr('rx', 3);

  // Absent ratio segment (top)
  g.selectAll('.bar-absent')
    .data(recorded)
    .join('rect')
    .attr('class', 'bar-absent')
    .attr('x', (d) => x(d.dateKey))
    .attr('y', y(100))
    .attr('width', x.bandwidth())
    .attr('height', (d) => Math.max(0, y(d.presentRate) - y(100)))
    .attr('rx', 3);

  // Present-rate trend line connecting recorded days
  if (recorded.length >= 2) {
    const lineGen = d3
      .line()
      .x((d) => x(d.dateKey) + x.bandwidth() / 2)
      .y((d) => y(d.presentRate))
      .curve(d3.curveMonotoneX);

    g.append('path')
      .datum(recorded)
      .attr('class', 'trend-line-path')
      .attr('fill', 'none')
      .attr('d', lineGen);
  }

  // Dots on recorded days
  g.selectAll('.trend-dot')
    .data(recorded)
    .join('circle')
    .attr('class', 'trend-dot')
    .attr('cx', (d) => x(d.dateKey) + x.bandwidth() / 2)
    .attr('cy', (d) => y(d.presentRate))
    .attr('r', 3.5);

  // Invisible hit targets for hover tooltip
  g.selectAll('.bar-hit')
    .data(days)
    .join('rect')
    .attr('class', 'bar-hit')
    .attr('x', (d) => x(d.dateKey))
    .attr('y', 0)
    .attr('width', x.bandwidth())
    .attr('height', innerHeight)
    .attr('fill', 'transparent')
    .on('mouseenter focus', (event, d) => {
      tooltip.hidden = false;
      if (d.hasData) {
        tooltip.innerHTML = `
          <b>${d.fullDate}</b><br>
          Có mặt: <span>${d.present} (${d.presentRate}%)</span> · Vắng: <span>${d.absent} (${d.absentRate}%)</span>
        `;
      } else {
        tooltip.innerHTML = `<b>${d.fullDate}</b><br>Chưa có dữ liệu điểm danh`;
      }
      const wrapRect = chartWrap.getBoundingClientRect();
      const targetRect = event.currentTarget.getBoundingClientRect();
      const relLeft = targetRect.left - wrapRect.left + targetRect.width / 2;
      tooltip.style.left = `${Math.min(Math.max(relLeft, 85), wrapRect.width - 85)}px`;
    })
    .on('mouseleave blur', () => {
      tooltip.hidden = true;
    });

  if (summary.recordedDays === 0) {
    const note = document.createElement('div');
    note.className = 'trend-empty-note';
    note.textContent =
      'Đánh dấu điểm danh hôm nay hoặc bấm “Lưu buổi này” qua các ngày để theo dõi biểu đồ xu hướng 30 ngày.';
    container.appendChild(note);
  }
}
