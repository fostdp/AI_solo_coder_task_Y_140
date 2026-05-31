class MultiPhysicsField {
    constructor(name, gridPoints, params) {
        this.name = name;
        this.gridPoints = gridPoints;
        this.params = params;
        this.state = new Array(gridPoints).fill(0);
        this.derivatives = new Array(gridPoints).fill(0);
        this.couplingData = {};
    }

    setCouplingData(key, value) {
        this.couplingData[key] = value;
    }

    getCouplingData(key) {
        return this.couplingData[key];
    }

    initialize(initialValue) {
        if (typeof initialValue === 'number') {
            this.state = new Array(this.gridPoints).fill(initialValue);
        } else if (Array.isArray(initialValue)) {
            this.state = [...initialValue];
        }
    }

    getState() {
        return [...this.state];
    }

    setState(newState) {
        this.state = [...newState];
    }

    getValueAt(index) {
        return this.state[index];
    }

    setValueAt(index, value) {
        this.state[index] = value;
    }

    getAverage() {
        return this.state.reduce((a, b) => a + b, 0) / this.gridPoints;
    }

    getMax() {
        return Math.max(...this.state);
    }

    getMin() {
        return Math.min(...this.state);
    }

    step(dt, couplingInterface) {
        throw new Error('Subclasses must implement step()');
    }
}

class GlassTransitionCoupling {
    constructor(params) {
        this.params = params;
        this.glassTransitionTempDry = params.glassTransitionTempDry;
        this.glassTransitionTempWater = params.glassTransitionTempWater;
        this.gordonTaylorK = params.gordonTaylorK;
    }

    calculateTg(moisture) {
        const w1 = moisture / 100;
        const w2 = 1 - w1;
        if (w2 <= 0) return this.glassTransitionTempWater;
        const Tg = (this.glassTransitionTempDry * w2 + this.gordonTaylorK * this.glassTransitionTempWater * w1) 
                   / (w2 + this.gordonTaylorK * w1);
        return Tg;
    }

    calculatePlasticizationFactor(moisture) {
        const Tg_dry = this.glassTransitionTempDry;
        const Tg_wet = this.calculateTg(moisture);
        return Math.exp((Tg_dry - Tg_wet) / 20);
    }

    getEffectiveTg(initialMoisture) {
        return this.calculateTg(initialMoisture);
    }

    getTemperatureFactor(temperature, effectiveTg) {
        const Tdiff = temperature - effectiveTg;
        return Math.min(10, Math.max(0.1, Math.exp(Tdiff / 10)));
    }
}

class ThermalField extends MultiPhysicsField {
    constructor(gridPoints, params) {
        super('thermal', gridPoints, params);
        this.rho = 1000;
        this.cp = 4200;
        this.alpha = params.thermalConductivity / (this.rho * this.cp);
        this.dz = params.sampleThickness / gridPoints;
    }

    step(dt, couplingInterface) {
        const { gridPoints, shelfTemperature, latentHeatSublimation } = this.params;
        const dz_m = this.dz * 0.001;
        const newTemp = new Array(gridPoints);
        const moistureField = couplingInterface.getFieldState('mass');
        const crustThickness = couplingInterface.getCouplingValue('crustThickness');

        for (let i = 0; i < gridPoints; i++) {
            if (i === 0) {
                newTemp[i] = shelfTemperature;
            } else if (i === gridPoints - 1) {
                const d2Tdz2 = (this.state[i] - 2 * this.state[i] + this.state[i-1]) / (dz_m * dz_m);
                const h = 10;
                const surfaceConv = h * (this.state[i-1] - this.state[i]) / (this.rho * this.cp * dz_m);
                newTemp[i] = this.state[i] + dt * (this.alpha * d2Tdz2 + surfaceConv);
            } else {
                const T_i = this.state[i];
                const T_ip1 = this.state[i+1];
                const T_im1 = this.state[i-1];
                
                const d2Tdz2 = (T_ip1 - 2*T_i + T_im1) / (dz_m * dz_m);
                
                let sublimationCooling = 0;
                if (moistureField[i] > 5 && T_i > -50 && T_i < 0) {
                    const sublimationRate = couplingInterface.getCouplingValue('sublimationRate', i);
                    sublimationCooling = -sublimationRate * latentHeatSublimation * 1000 / (this.rho * this.cp);
                }

                const deltaT = dt * (this.alpha * d2Tdz2 + sublimationCooling);
                newTemp[i] = T_i + deltaT;
            }
        }

        this.state = newTemp;
    }
}

class MassTransferField extends MultiPhysicsField {
    constructor(gridPoints, params) {
        super('mass', gridPoints, params);
        this.dz = params.sampleThickness / gridPoints;
        this.maxChangePerStep = 2.0;
    }

    step(dt, couplingInterface) {
        const { gridPoints, waterDiffusivity, vacuumPressure, crustFormationMoisture } = this.params;
        const newMoisture = new Array(gridPoints);
        const D_eff = waterDiffusivity * (vacuumPressure < 100 ? 5 : 1);
        const dryLayerStartIdx = gridPoints - Math.floor(couplingInterface.getCouplingValue('dryLayerFront') / this.dz);
        const crustThickness = couplingInterface.getCouplingValue('crustThickness');
        const dz_m = this.dz * 0.001;

        for (let i = 0; i < gridPoints; i++) {
            if (i === gridPoints - 1) {
                let surfaceDryingRate = 0.05 * this.state[i];
                const tempField = couplingInterface.getFieldState('thermal');
                if (tempField[i] > -10) {
                    surfaceDryingRate *= 1.5;
                }
                if (tempField[i] > 0) {
                    surfaceDryingRate *= 1.3;
                }
                
                const dCdz_left = (this.state[i] - this.state[i-1]) / dz_m;
                const diffusionIn = D_eff * dCdz_left / dz_m * dt;
                
                let newValue = this.state[i] + diffusionIn - dt * surfaceDryingRate;
                newValue = Math.max(0, Math.min(100, newValue));
                newValue = Math.max(this.state[i] - this.maxChangePerStep, Math.min(this.state[i] + this.maxChangePerStep, newValue));
                
                newMoisture[i] = newValue;
            } else if (i === 0) {
                newMoisture[i] = this.state[i];
            } else {
                let D_local = D_eff;
                if (crustThickness > 0 && i > dryLayerStartIdx) {
                    D_local *= 0.3;
                }
                
                const d2Cdz2 = (this.state[i+1] - 2 * this.state[i] + this.state[i-1]) / (dz_m * dz_m);
                
                const diffusionTerm = D_local * d2Cdz2;
                const sublimationLoss = couplingInterface.getCouplingValue('sublimationRate', i) * dt;
                
                let newValue = this.state[i] + dt * diffusionTerm - sublimationLoss;
                newValue = Math.max(0, Math.min(100, newValue));
                newValue = Math.max(this.state[i] - this.maxChangePerStep, Math.min(this.state[i] + this.maxChangePerStep, newValue));
                
                newMoisture[i] = newValue;
            }
        }

        this.state = newMoisture;
    }

    calculateDryLayerFront() {
        let dryLayerCount = 0;
        for (let i = this.gridPoints - 1; i >= 0; i--) {
            if (this.state[i] < 40) {
                dryLayerCount++;
            } else {
                break;
            }
        }
        return dryLayerCount * this.dz;
    }

    calculateCrustThickness(crustFormationMoisture) {
        let crustCount = 0;
        for (let i = this.gridPoints - 1; i >= 0; i--) {
            if (this.state[i] < crustFormationMoisture) {
                crustCount++;
            } else {
                break;
            }
        }
        return crustCount * this.dz;
    }

    calculateSublimationRate(i, couplingInterface) {
        const { vacuumPressure } = this.params;
        const tempField = couplingInterface.getFieldState('thermal');
        const T = tempField[i];
        const saturationPressure = 611 * Math.exp(21.875 * T / (T + 265.5));
        const drivingForce = Math.max(0, saturationPressure - vacuumPressure);
        
        const crustThickness = couplingInterface.getCouplingValue('crustThickness');
        let crustResistance = 1;
        if (crustThickness > 0 && i < crustThickness / this.dz) {
            const crustFraction = 1 - i * this.dz / crustThickness;
            crustResistance = 1 + crustFraction * 3;
        }
        
        const rate = drivingForce / 1000 * this.state[i] / 100 / crustResistance;
        return Math.min(rate, this.state[i] / 10);
    }
}

class ViscoelasticField extends MultiPhysicsField {
    constructor(gridPoints, params) {
        super('viscoelastic', gridPoints, params);
        this.stress = new Array(gridPoints).fill(0);
        this.strainRate = new Array(gridPoints).fill(0);
        this.thicknessProfile = new Array(gridPoints).fill(params.sampleThickness / gridPoints);
        this.dz = params.sampleThickness / gridPoints;
        this.glassTransitionCoupling = new GlassTransitionCoupling(params);
    }

    initializeThickness() {
        this.thicknessProfile = new Array(this.gridPoints).fill(this.dz);
    }

    step(dt, couplingInterface) {
        const { gridPoints, crustConstraintFactor, initialMoisture, elasticModulus, viscosity, maxwellRelaxationTime } = this.params;
        const newCollapse = new Array(gridPoints);
        const newStress = new Array(gridPoints);
        const E = elasticModulus;
        const eta = viscosity;
        const tau = maxwellRelaxationTime;

        const tempField = couplingInterface.getFieldState('thermal');
        const moistureField = couplingInterface.getFieldState('mass');
        const dryLayerFront = couplingInterface.getCouplingValue('dryLayerFront');
        const crustThickness = couplingInterface.getCouplingValue('crustThickness');

        const dryLayerCount = Math.floor(dryLayerFront / this.dz);
        const dryLayerStartIdx = gridPoints - dryLayerCount;
        const crustIdx = gridPoints - Math.floor(crustThickness / this.dz);
        const effectiveTg = this.glassTransitionCoupling.getEffectiveTg(initialMoisture);
        const plasticization = this.glassTransitionCoupling.calculatePlasticizationFactor(initialMoisture);

        for (let i = 0; i < gridPoints; i++) {
            const T = tempField[i];
            const localTg = effectiveTg;
            const isInDryLayer = i >= dryLayerStartIdx;
            
            if (T > localTg && isInDryLayer) {
                const temperatureFactor = this.glassTransitionCoupling.getTemperatureFactor(T, localTg);
                const localTau = tau / (temperatureFactor * plasticization);
                const localEta = eta / (temperatureFactor * plasticization);

                let structuralDrivingForce = 0.5 * (1 - moistureField[i] / 100) * temperatureFactor * plasticization;
                
                if (crustThickness > 0 && i >= crustIdx && i < crustIdx + 10 && i < gridPoints - 1) {
                    const crustInterfaceStress = crustConstraintFactor * (1 - moistureField[crustIdx] / 100);
                    structuralDrivingForce += crustInterfaceStress * plasticization;
                }

                let depthFactor = 1.0;
                if (dryLayerCount > 1) {
                    const relativeDepth = (i - dryLayerStartIdx) / dryLayerCount;
                    depthFactor = 1 + relativeDepth * 1.5;
                }

                const viscousStrain = structuralDrivingForce * dt / localTau;
                const elasticStrain = this.stress[i] / E;
                const totalStrain = elasticStrain + viscousStrain;
                
                newStress[i] = this.stress[i] + dt * (E * (structuralDrivingForce - this.strainRate[i]) - this.stress[i] / localTau);
                
                let constraintFactor = 1;
                if (i < gridPoints - 1 && this.state[i+1] > 0 && moistureField[i+1] < this.params.crustFormationMoisture) {
                    constraintFactor = 0.6;
                }
                
                newCollapse[i] = Math.min(60, this.state[i] + totalStrain * 20 * dt * constraintFactor * depthFactor);
                this.strainRate[i] = this.stress[i] / localEta;
            } else {
                newCollapse[i] = this.state[i];
                newStress[i] = this.stress[i] * Math.exp(-dt / 10);
            }
        }

        this.state = newCollapse;
        this.stress = newStress;
    }

    getAverageCollapse(dryLayerFront) {
        const dryLayerCount = Math.floor(dryLayerFront / this.dz);
        const dryLayerStartIdx = this.gridPoints - dryLayerCount;
        
        if (dryLayerCount > 0) {
            let sum = 0;
            for (let i = dryLayerStartIdx; i < this.gridPoints; i++) {
                sum += this.state[i];
            }
            return sum / dryLayerCount;
        }
        return 0;
    }

    updateThicknessProfile() {
        for (let i = 0; i < this.gridPoints; i++) {
            const collapseFactor = this.state[i] / 100;
            this.thicknessProfile[i] = this.dz * Math.max(0.05, 1 - collapseFactor);
        }
    }

    calculateVolumeShrinkage() {
        let totalThickness = 0;
        for (let i = 0; i < this.gridPoints; i++) {
            totalThickness += this.thicknessProfile[i];
        }
        const initialThickness = this.gridPoints * this.dz;
        return (1 - totalThickness / initialThickness) * 100;
    }

    calculateRehydrationCapacity(dryLayerFront) {
        let totalPorosityLoss = 0;
        let count = 0;

        for (let i = 0; i < this.gridPoints; i++) {
            if (dryLayerFront > i * this.dz) {
                const collapseFactor = this.state[i] / 100;
                const porosityFactor = 1 - 0.8 * collapseFactor;
                totalPorosityLoss += (1 - porosityFactor);
                count++;
            }
        }

        if (count > 0) {
            const avgPorosityLoss = totalPorosityLoss / count;
            return 100 * (1 - avgPorosityLoss * 0.9);
        }
        return 100;
    }
}

class CouplingInterface {
    constructor() {
        this.fields = {};
        this.couplingValues = {};
    }

    registerField(field) {
        this.fields[field.name] = field;
    }

    getFieldState(fieldName) {
        return this.fields[fieldName] ? this.fields[fieldName].getState() : null;
    }

    setCouplingValue(key, value, index = null) {
        if (index !== null) {
            if (!this.couplingValues[key]) {
                this.couplingValues[key] = new Array(this.fields.thermal.gridPoints).fill(0);
            }
            this.couplingValues[key][index] = value;
        } else {
            this.couplingValues[key] = value;
        }
    }

    getCouplingValue(key, index = null) {
        if (index !== null) {
            return this.couplingValues[key] ? this.couplingValues[key][index] : 0;
        }
        return this.couplingValues[key];
    }

    updateCouplingValues() {
        const massField = this.fields.mass;
        const thermalField = this.fields.thermal;
        
        const dryLayerFront = massField.calculateDryLayerFront();
        this.setCouplingValue('dryLayerFront', dryLayerFront);
        
        const crustThickness = massField.calculateCrustThickness(this.fields.viscoelastic.params.crustFormationMoisture);
        this.setCouplingValue('crustThickness', crustThickness);
        
        for (let i = 0; i < this.fields.thermal.gridPoints; i++) {
            const sublimationRate = massField.calculateSublimationRate(i, this);
            this.setCouplingValue('sublimationRate', sublimationRate, i);
        }
    }
}

class FreezeDryingSimulation {
    constructor(params) {
        const shelfTemp = params.shelfTemperature || 0;
        this.params = {
            gridPoints: 100,
            sampleThickness: params.sampleThickness || 15,
            initialTemperature: -40,
            initialMoisture: params.initialMoisture || 75,
            shelfTemperature: shelfTemp,
            vacuumPressure: params.vacuumPressure || 100,
            thermalConductivity: 0.15,
            waterDiffusivity: 5e-10,
            latentHeatSublimation: 2830,
            glassTransitionTempDry: 40,
            glassTransitionTempWater: -50,
            gordonTaylorK: 2.0,
            maxwellRelaxationTime: 100,
            elasticModulus: 1e5,
            viscosity: 1e8,
            crustFormationMoisture: 15,
            crustConstraintFactor: 2.5,
            ...params
        };

        this.time = 0;
        this.dt = 0.05;
        this.isRunning = false;
        this.dz = this.params.sampleThickness / this.params.gridPoints;
        
        this.couplingInterface = new CouplingInterface();
        
        this.thermalField = new ThermalField(this.params.gridPoints, this.params);
        this.massField = new MassTransferField(this.params.gridPoints, this.params);
        this.viscoelasticField = new ViscoelasticField(this.params.gridPoints, this.params);
        
        this.couplingInterface.registerField(this.thermalField);
        this.couplingInterface.registerField(this.massField);
        this.couplingInterface.registerField(this.viscoelasticField);
        
        this.glassTransitionCoupling = new GlassTransitionCoupling(this.params);
        
        this.thermalField.initialize(this.params.initialTemperature);
        this.massField.initialize(this.params.initialMoisture);
        this.viscoelasticField.initialize(0);
        this.viscoelasticField.initializeThickness();
        
        this.averageCollapse = 0;
        this.rehydrationCapacity = 100;
        this.volumeShrinkage = 0;
        
        this.tempHistory = [];
        this.collapseHistory = [];
    }

    updateParameters(newParams) {
        Object.assign(this.params, newParams);
        this.dz = this.params.sampleThickness / this.params.gridPoints;
    }

    calculateGlassTransitionTemp(moisture) {
        return this.glassTransitionCoupling.calculateTg(moisture);
    }

    calculatePlasticizationFactor(moisture) {
        return this.glassTransitionCoupling.calculatePlasticizationFactor(moisture);
    }

    step() {
        const actualDt = this.dt * this.speedMultiplier;
        
        this.couplingInterface.updateCouplingValues();
        
        this.thermalField.step(actualDt, this.couplingInterface);
        this.massField.step(actualDt, this.couplingInterface);
        this.viscoelasticField.step(actualDt, this.couplingInterface);
        
        this.couplingInterface.updateCouplingValues();
        
        this.viscoelasticField.updateThicknessProfile();
        this.volumeShrinkage = this.viscoelasticField.calculateVolumeShrinkage();
        
        const dryLayerFront = this.couplingInterface.getCouplingValue('dryLayerFront');
        this.averageCollapse = this.viscoelasticField.getAverageCollapse(dryLayerFront);
        this.rehydrationCapacity = this.viscoelasticField.calculateRehydrationCapacity(dryLayerFront);

        this.time += actualDt / 3600;
        
        if (this.time % 0.1 < actualDt / 3600) {
            this.recordHistory();
        }
    }

    recordHistory() {
        this.tempHistory.push({
            time: this.time,
            profile: this.thermalField.getState()
        });
        
        this.collapseHistory.push({
            time: this.time,
            profile: this.viscoelasticField.getState()
        });

        if (this.tempHistory.length > 50) {
            this.tempHistory.shift();
            this.collapseHistory.shift();
        }
    }

    getState() {
        return {
            time: this.time,
            temperature: this.thermalField.getState(),
            moisture: this.massField.getState(),
            collapse: this.viscoelasticField.getState(),
            stress: [...this.viscoelasticField.stress],
            thicknessProfile: [...this.viscoelasticField.thicknessProfile],
            dryLayerFront: this.couplingInterface.getCouplingValue('dryLayerFront'),
            crustThickness: this.couplingInterface.getCouplingValue('crustThickness'),
            averageCollapse: this.averageCollapse,
            rehydrationCapacity: this.rehydrationCapacity,
            volumeShrinkage: this.volumeShrinkage,
            gridPoints: this.params.gridPoints,
            dz: this.dz,
            sampleThickness: this.params.sampleThickness,
            shelfTemperature: this.params.shelfTemperature,
            vacuumPressure: this.params.vacuumPressure,
            initialMoisture: this.params.initialMoisture,
            glassTransitionTempDry: this.params.glassTransitionTempDry
        };
    }

    getSnapshotData() {
        return {
            simulation_time: this.time,
            temperature_profile: this.thermalField.getState(),
            moisture_profile: this.massField.getState(),
            collapse_profile: this.viscoelasticField.getState(),
            thickness_profile: [...this.viscoelasticField.thicknessProfile],
            stress_profile: [...this.viscoelasticField.stress],
            dry_layer_thickness: this.couplingInterface.getCouplingValue('dryLayerFront'),
            crust_thickness: this.couplingInterface.getCouplingValue('crustThickness'),
            average_collapse: this.averageCollapse,
            rehydration_capacity: this.rehydrationCapacity,
            volume_shrinkage: this.volumeShrinkage,
            sample_thickness: this.params.sampleThickness,
            grid_points: this.params.gridPoints,
            dz: this.dz
        };
    }

    loadSnapshot(snapshot) {
        this.time = snapshot.simulation_time;
        this.thermalField.setState(snapshot.temperature_profile);
        this.viscoelasticField.setState(snapshot.collapse_profile);
        
        if (snapshot.thickness_profile) {
            this.viscoelasticField.thicknessProfile = [...snapshot.thickness_profile];
        }
        if (snapshot.moisture_profile) {
            this.massField.setState(snapshot.moisture_profile);
        }
        if (snapshot.volume_shrinkage !== undefined) {
            this.volumeShrinkage = snapshot.volume_shrinkage;
        }
        if (snapshot.crust_thickness !== undefined) {
            this.couplingInterface.setCouplingValue('crustThickness', snapshot.crust_thickness);
        }
        
        this.isRunning = false;
    }

    reset() {
        this.time = 0;
        this.thermalField.initialize(this.params.initialTemperature);
        this.massField.initialize(this.params.initialMoisture);
        this.viscoelasticField.initialize(0);
        this.viscoelasticField.initializeThickness();
        this.averageCollapse = 0;
        this.rehydrationCapacity = 100;
        this.volumeShrinkage = 0;
        this.tempHistory = [];
        this.collapseHistory = [];
        this.isRunning = false;
    }

    start(speed = 10) {
        const dz_m = this.dz * 0.001;
        const alpha = this.params.thermalConductivity / (1000 * 4200);
        const maxStableDt = (dz_m * dz_m) / (2 * alpha);
        const maxSpeed = Math.floor(maxStableDt / this.dt);
        this.speedMultiplier = Math.min(speed, Math.max(1, maxSpeed));
        this.isRunning = true;
    }

    pause() {
        this.isRunning = false;
    }

    isComplete() {
        const totalMoisture = this.massField.getState().reduce((a, b) => a + b, 0);
        return totalMoisture < this.params.gridPoints * 5;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = FreezeDryingSimulation;
    module.exports.MultiPhysicsField = MultiPhysicsField;
    module.exports.ThermalField = ThermalField;
    module.exports.MassTransferField = MassTransferField;
    module.exports.ViscoelasticField = ViscoelasticField;
    module.exports.CouplingInterface = CouplingInterface;
    module.exports.GlassTransitionCoupling = GlassTransitionCoupling;
} else if (typeof window !== 'undefined') {
    window.FreezeDryingSimulation = FreezeDryingSimulation;
    window.MultiPhysicsField = MultiPhysicsField;
    window.ThermalField = ThermalField;
    window.MassTransferField = MassTransferField;
    window.ViscoelasticField = ViscoelasticField;
    window.CouplingInterface = CouplingInterface;
    window.GlassTransitionCoupling = GlassTransitionCoupling;
}