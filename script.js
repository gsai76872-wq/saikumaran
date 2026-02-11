document.addEventListener('DOMContentLoaded', () => {
    // DOM Elements
    const form = document.getElementById('calculator-form');
    const resultsSection = document.getElementById('results-section');
    const calculateBtn = document.getElementById('calculate-btn');
    const errorMessage = document.getElementById('error-message');
    let chartInstance = null;

    // Configuration
    const RAINFALL_API_URL = 'https://archive-api.open-meteo.com/v1/archive';
    const GEOCODING_API_URL = 'https://geocoding-api.open-meteo.com/v1/search';
    const RUNOFF_COEFFICIENT = 0.8;
    const WATER_COST_PER_LITER = 0.25; // Estimated average in INR

    // Comparison Elements
    const compareBtn = document.getElementById('compare-btn');
    const comparisonSection = document.getElementById('comparison-section');
    const comparisonResults = document.getElementById('comparison-results');

    // Event Listeners
    form.addEventListener('submit', handleFormSubmit);
    compareBtn.addEventListener('click', handleComparison);

    async function handleFormSubmit(e) {
        e.preventDefault();

        // Reset UI
        hideError();
        setLoading(true);
        comparisonSection.classList.add('hidden'); // Hide comparison if re-calculating
        comparisonResults.classList.add('hidden');

        // Get Input Values
        const city = document.getElementById('location').value;
        const roofArea = parseFloat(document.getElementById('roof-area').value);
        const areaUnit = document.getElementById('area-unit').value;
        const buildingType = document.getElementById('building-type').value;

        try {
            // 1. Get Coordinates
            const coords = await fetchCoordinates(city);
            if (!coords) throw new Error('City not found. Please try again.');

            // 2. Get Rainfall Data
            const annualRainfall = await fetchAnnualRainfall(coords.lat, coords.lon);

            // 3. Calculate Results
            const areaInM2 = convertAreaToM2(roofArea, areaUnit);
            const results = calculateHarvest(areaInM2, annualRainfall);

            // 4. Update UI
            displayResults(results, city);
            resultsSection.classList.remove('hidden');
            comparisonSection.classList.remove('hidden'); // Show comparison option

            // Scroll to results
            resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });

        } catch (error) {
            showError(error.message);
            resultsSection.classList.add('hidden');
            comparisonSection.classList.add('hidden');
        } finally {
            setLoading(false);
        }
    }

    async function handleComparison() {
        const city1 = document.getElementById('location').value; // Original City
        const city2 = document.getElementById('compare-location').value;

        if (!city2) return;

        const roofArea = parseFloat(document.getElementById('roof-area').value);
        const areaUnit = document.getElementById('area-unit').value;
        const areaInM2 = convertAreaToM2(roofArea, areaUnit);

        const btn = document.getElementById('compare-btn');
        const originalText = btn.innerText;
        btn.innerText = 'Comparing...';
        btn.disabled = true;

        try {
            // Fetch for City 2
            const coords2 = await fetchCoordinates(city2);
            if (!coords2) throw new Error(`Could not find ${city2}`);

            const rain2 = await fetchAnnualRainfall(coords2.lat, coords2.lon);
            const results2 = calculateHarvest(areaInM2, rain2);

            // Fetch for City 1 (Already have it, but for simplicity of logic/freshness let's grab or pass it)
            // Actually, better to store the last result of city 1 globally or re-fetch.
            // To ensure consistency, let's re-fetch City 1 or parse from UI.
            // Optimized: We already have City 1's coords and rainfall if we really wanted to save state,
            // but fetching again is cheap and robust here.

            const coords1 = await fetchCoordinates(city1);
            const rain1 = await fetchAnnualRainfall(coords1.lat, coords1.lon);
            const results1 = calculateHarvest(areaInM2, rain1);

            displayComparison(city1, results1, city2, results2);

        } catch (error) {
            showError(error.message);
        } finally {
            btn.innerText = originalText;
            btn.disabled = false;
        }
    }

    function displayComparison(name1, res1, name2, res2) {
        document.getElementById('comp-city-1').textContent = name1;
        document.getElementById('comp-city-2').textContent = name2; // Use fetched name if available

        document.getElementById('comp-val-1').textContent = res1.liters.toLocaleString() + " L";
        document.getElementById('comp-val-2').textContent = res2.liters.toLocaleString() + " L";

        // Calculate percentages for bars
        const max = Math.max(res1.liters, res2.liters);
        const p1 = (res1.liters / max) * 100;
        const p2 = (res2.liters / max) * 100;

        document.getElementById('comp-bar-1').style.width = `${p1}%`;
        document.getElementById('comp-bar-2').style.width = `${p2}%`;

        // Highlight winner
        const card1 = document.getElementById('comp-original');
        const card2 = document.getElementById('comp-target');

        // Reset styles
        card1.style.background = 'rgba(255, 255, 255, 0.5)';
        card2.style.background = 'rgba(255, 255, 255, 0.5)';

        if (res1.liters > res2.liters) {
            card1.style.background = 'rgba(76, 175, 80, 0.2)'; // Green tint
        } else {
            card2.style.background = 'rgba(76, 175, 80, 0.2)';
        }

        comparisonResults.classList.remove('hidden');
    }

    async function fetchCoordinates(city) {
        try {
            const response = await fetch(`${GEOCODING_API_URL}?name=${encodeURIComponent(city)}&count=1&language=en&format=json`);
            const data = await response.json();

            if (!data.results || data.results.length === 0) return null;

            return {
                lat: data.results[0].latitude,
                lon: data.results[0].longitude,
                name: data.results[0].name
            };
        } catch (error) {
            throw new Error('Failed to fetch location data.');
        }
    }

    async function fetchAnnualRainfall(lat, lon) {
        // Fetch data for the last full year (e.g., 2023)
        const lastYear = new Date().getFullYear() - 1;
        const startDate = `${lastYear}-01-01`;
        const endDate = `${lastYear}-12-31`;

        try {
            const url = `${RAINFALL_API_URL}?latitude=${lat}&longitude=${lon}&start_date=${startDate}&end_date=${endDate}&daily=rain_sum&timezone=auto`;
            const response = await fetch(url);
            const data = await response.json();

            // Sum up daily rainfall
            const totalRainfall = data.daily.rain_sum.reduce((acc, curr) => acc + (curr || 0), 0);
            return totalRainfall; // in mm
        } catch (error) {
            throw new Error('Failed to fetch rainfall data.');
        }
    }

    function convertAreaToM2(area, unit) {
        if (unit === 'ft2') {
            return area * 0.092903;
        }
        return area;
    }

    function calculateHarvest(areaM2, rainfallMm) {
        // Formula: Rainwater Collected (L) = Area (m2) * Rainfall (mm) * Efficiency (0.8)
        const annualHarvestLiters = areaM2 * rainfallMm * RUNOFF_COEFFICIENT;
        const moneySaved = annualHarvestLiters * WATER_COST_PER_LITER;

        // Recommended tank size: approx 5% of annual harvest or 2 weeks of dry spell? 
        // Simple rule of thumb: 2 weeks supply assuming usage. 
        // Better rule for harvesting: capture 80-90% of yield. Let's say 1 month capacity.
        // Approx 1/12 of annual harvest is a good starting point for tank size estimation.
        const recommendedTankSize = annualHarvestLiters / 12;

        return {
            liters: Math.round(annualHarvestLiters),
            savings: Math.round(moneySaved),
            tankSize: Math.round(recommendedTankSize),
            rainfall: Math.round(rainfallMm)
        };
    }

    function displayResults(results, city) {
        // Animate Numbers
        animateValue("annual-water", 0, results.liters, 1500, " L");
        animateValue("money-saved", 0, results.savings, 1500, "₹");
        animateValue("tank-size", 0, results.tankSize, 1500, " L");

        // Determine Badge
        const badgeEl = document.getElementById('eco-badge');
        updateBadge(badgeEl, results.liters);

        // Update Chart
        renderChart(results.savings);
    }

    function updateBadge(element, liters) {
        let tier = "Bronze";
        let color = "#CD7F32"; // Bronze

        if (liters > 100000) {
            tier = "Eco Champion";
            color = "#00C853"; // Bright Green
        } else if (liters > 50000) {
            tier = "Gold";
            color = "#FFD700"; // Gold
        } else if (liters > 20000) {
            tier = "Silver";
            color = "#C0C0C0"; // Silver
        }

        element.textContent = tier;
        element.style.backgroundColor = color;
    }

    function renderChart(annualSavings) {
        const ctx = document.getElementById('savingsChart').getContext('2d');

        // Generate 5 years of data (considering 5% inflation/price hike)
        const labels = ['Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5'];
        const data = [];
        let cumulative = 0;

        for (let i = 0; i < 5; i++) {
            // Simple compound growth of savings value
            let yearlySaving = annualSavings * Math.pow(1.05, i);
            cumulative += yearlySaving;
            data.push(cumulative);
        }

        if (chartInstance) {
            chartInstance.destroy();
        }

        chartInstance = new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Cumulative Savings (₹)',
                    data: data,
                    borderColor: '#4CAF50',
                    backgroundColor: 'rgba(76, 175, 80, 0.2)',
                    borderWidth: 3,
                    fill: true,
                    tension: 0.4
                }]
            },
            options: {
                responsive: true,
                plugins: {
                    legend: {
                        position: 'bottom'
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true
                    }
                }
            }
        });
    }

    function animateValue(id, start, end, duration, suffix = "") {
        const obj = document.getElementById(id);
        let startTimestamp = null;
        const step = (timestamp) => {
            if (!startTimestamp) startTimestamp = timestamp;
            const progress = Math.min((timestamp - startTimestamp) / duration, 1);

            // Format number with commas
            const currentVal = Math.floor(progress * (end - start) + start);
            const formattedVal = currentVal.toLocaleString();

            obj.innerHTML = (suffix === "₹") ? "₹" + formattedVal : formattedVal + suffix;

            if (progress < 1) {
                window.requestAnimationFrame(step);
            }
        };
        window.requestAnimationFrame(step);
    }

    function setLoading(isLoading) {
        const btn = document.getElementById('calculate-btn');
        const loader = btn.querySelector('.loader');

        if (isLoading) {
            btn.disabled = true;
            loader.style.display = 'inline-block';
            btn.style.opacity = '0.7';
        } else {
            btn.disabled = false;
            loader.style.display = 'none';
            btn.style.opacity = '1';
        }
    }

    function showError(msg) {
        errorMessage.textContent = msg;
    }

    function hideError() {
        errorMessage.textContent = '';
    }
});
