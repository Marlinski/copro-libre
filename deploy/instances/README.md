# Instances

Un dossier par déploiement (non versionné), qui réutilise `deploy/k8s` et n'y ajoute que ce qui est
propre à l'instance (domaine, tag d'image…). Exemple `deploy/instances/ma-copro/kustomization.yaml` :

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - ../../k8s
patches:
  - target: { kind: Ingress, name: app }
    patch: |-
      - op: replace
        path: /spec/rules/0/host
        value: copro.example.org
```

Déploiement : `kubectl --context <ctx> apply -k deploy/instances/ma-copro`
