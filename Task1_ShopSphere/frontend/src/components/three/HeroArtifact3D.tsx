import { ContactShadows, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { useRef, useState } from "react";
import type { Group } from "three";

function SolisSculpturalLamp({ interactive }: { interactive: boolean }) {
  const groupRef = useRef<Group>(null);

  useFrame((_, delta) => {
    if (groupRef.current && !interactive) {
      groupRef.current.rotation.y += delta * 0.25;
    }
  });

  return (
    <group ref={groupRef} position={[0, -0.55, 0]}>
      {/* Weighted travertine plinth */}
      <mesh position={[0, 0.08, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[1.05, 1.12, 0.16, 48]} />
        <meshStandardMaterial color="#DCD6C8" roughness={0.85} metalness={0.05} />
      </mesh>

      {/* Machined obsidian aluminum base */}
      <mesh position={[0, 0.23, 0]} castShadow>
        <cylinderGeometry args={[0.62, 0.68, 0.14, 48]} />
        <meshStandardMaterial color="#181817" roughness={0.42} metalness={0.75} />
      </mesh>

      {/* Brushed bronze rotary dial accent */}
      <mesh position={[0.38, 0.31, 0.22]} castShadow>
        <cylinderGeometry args={[0.09, 0.09, 0.05, 24]} />
        <meshStandardMaterial color="#9A6844" roughness={0.3} metalness={0.85} />
      </mesh>

      {/* Angled vertical column */}
      <mesh position={[-0.14, 1.05, 0]} rotation={[0, 0, -0.14]} castShadow>
        <cylinderGeometry args={[0.045, 0.05, 1.55, 24]} />
        <meshStandardMaterial color="#1E1E1D" roughness={0.38} metalness={0.8} />
      </mesh>

      {/* Brushed bronze knuckle pivot */}
      <mesh position={[-0.02, 1.78, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.085, 0.085, 0.14, 28]} />
        <meshStandardMaterial color="#8A5A3B" roughness={0.28} metalness={0.88} />
      </mesh>

      {/* Cantilevered lamp arm */}
      <mesh position={[0.38, 1.88, 0]} rotation={[0, 0, Math.PI / 2 - 0.18]} castShadow>
        <cylinderGeometry args={[0.036, 0.04, 0.9, 24]} />
        <meshStandardMaterial color="#1E1E1D" roughness={0.38} metalness={0.8} />
      </mesh>

      {/* Anodized shade housing */}
      <mesh position={[0.78, 1.94, 0]} rotation={[0, 0, -0.18]} castShadow>
        <cylinderGeometry args={[0.42, 0.48, 0.12, 48]} />
        <meshStandardMaterial color="#161615" roughness={0.4} metalness={0.78} />
      </mesh>

      {/* Warm frosted opal diffuser */}
      <mesh position={[0.78, 1.87, 0]}>
        <sphereGeometry args={[0.36, 32, 20, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
        <meshStandardMaterial
          color="#FFF3DE"
          emissive="#F4C78D"
          emissiveIntensity={1.1}
          roughness={0.35}
        />
      </mesh>
    </group>
  );
}

export default function HeroArtifact3D() {
  const [isInteracting, setIsInteracting] = useState(false);

  return (
    <div className="relative h-full w-full min-w-0 max-w-full overflow-hidden">
      <Canvas
        dpr={[1, 1.5]}
        camera={{ position: [2.7, 2.0, 3.6], fov: 36 }}
        gl={{ antialias: true, powerPreference: "default" }}
        onPointerDown={() => setIsInteracting(true)}
        onPointerUp={() => setIsInteracting(false)}
      >
        <color attach="background" args={["#F2F0EA"]} />
        <ambientLight intensity={0.75} />
        <directionalLight position={[4, 6, 4]} intensity={1.35} color="#FFF8EC" />
        <directionalLight position={[-4, 2, -3]} intensity={0.45} color="#D8E2DC" />
        <pointLight position={[0.78, 1.6, 0]} intensity={1.1} distance={4} color="#FFD8A8" />

        <SolisSculpturalLamp interactive={isInteracting} />

        <ContactShadows
          position={[0, -0.55, 0]}
          opacity={0.28}
          scale={5}
          blur={2.2}
          frames={1}
        />

        <OrbitControls
          enableZoom={false}
          enablePan={false}
          enableDamping
          dampingFactor={0.07}
          minPolarAngle={Math.PI / 3.4}
          maxPolarAngle={Math.PI / 1.95}
        />
      </Canvas>
    </div>
  );
}
