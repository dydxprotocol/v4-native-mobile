//
//  dydxInjectiveDepositViewBuilder.swift
//  dydxPresenters
//

import Utilities
import dydxViews
import PlatformParticles
import RoutingKit
import ParticlesKit
import PlatformUI
import dydxStateManager
import dydxFormatter
import Combine
import Abacus

public class dydxInjectiveDepositViewBuilder: NSObject, ObjectBuilderProtocol {
    public func build<T>() -> T? {
        let presenter = dydxInjectiveDepositViewPresenter()
        let view = presenter.viewModel?.createView() ?? PlatformViewModel().createView()
        return dydxInjectiveDepositViewController(presenter: presenter, view: view, configuration: .default) as? T
    }
}

private class dydxInjectiveDepositViewController: HostingViewController<PlatformView, dydxInjectiveDepositViewModel> {
    override public func arrive(to request: RoutingRequest?, animated: Bool) -> Bool {
        request?.path == "/transfer/deposit/injective"
    }
}

private class dydxInjectiveDepositViewPresenter: HostedViewPresenter<dydxInjectiveDepositViewModel> {
    private static let subaccountDepositTimeoutSeconds = 120

    private var depositIds = Set<String>()
    // Kept out of `subscriptions`, which stop() cancels, so the wait survives a stop/start mid-deposit
    private var subaccountDepositWait: AnyCancellable?

    override init() {
        super.init()

        viewModel = dydxInjectiveDepositViewModel()
        viewModel?.sendAction = { [weak self] in
            self?.send()
        }
        viewModel?.doneAction = {
            Router.shared?.navigate(to: RoutingRequest(path: "/action/dismiss"), animated: true, completion: nil)
        }
    }

    override func start() {
        super.start()

        AbacusStateManager.shared.state.account
            .map { $0?.injectiveBalances?.usdc ?? 0 }
            .removeDuplicates()
            .sink { [weak self] usdc in
                guard let viewModel = self?.viewModel, [.empty, .ready, .failed].contains(viewModel.state) else { return }
                viewModel.amount = dydxFormatter.shared.raw(number: NSNumber(value: usdc), digits: 2)
                if viewModel.state != .failed {
                    viewModel.state = usdc > 0 ? .ready : .empty
                }
            }
            .store(in: &subscriptions)

        AbacusStateManager.shared.state.transfers
            .map(Self.depositIds)
            .sink { [weak self] in self?.depositIds = $0 }
            .store(in: &subscriptions)
    }

    private func send() {
        viewModel?.state = .sending
        viewModel?.errorMessage = nil
        let existingDepositIds = depositIds
        AbacusStateManager.shared.commitInjectiveDeposit { [weak self] success, error, _ in
            if success {
                // Stop showing the wallet deposits that funded Injective as in progress, but keep any still on their way
                AbacusStateManager.shared.removeCompletedDepositTransferInstances()
                self?.viewModel?.state = .depositing
                HapticFeedback.shared?.notify(type: .success)
                self?.awaitSubaccountDeposit(existingDepositIds: existingDepositIds)
            } else {
                // TODO(localization): show error?.localizedMessage once the gas sponsorship error keys exist
                self?.viewModel?.errorMessage = error?.message ?? "Something went wrong. Please try again."
                self?.viewModel?.state = .failed
                HapticFeedback.shared?.notify(type: .error)
            }
        }
    }

    // The IBC transfer only lands USDC in the dYdX wallet; dydxTransferSubaccountWorker then moves it into the subaccount
    private func awaitSubaccountDeposit(existingDepositIds: Set<String>) {
        subaccountDepositWait = AbacusStateManager.shared.state.transfers
            .map(Self.depositIds)
            .first { !$0.isSubset(of: existingDepositIds) }
            .map { _ in dydxInjectiveDepositViewModel.State.sent }
            .timeout(.seconds(Self.subaccountDepositTimeoutSeconds), scheduler: DispatchQueue.main)
            .replaceEmpty(with: .delayed)
            .receive(on: DispatchQueue.main)
            .sink { [weak self] state in
                self?.viewModel?.state = state
            }
    }

    private static func depositIds(_ transfers: [SubaccountTransfer]) -> Set<String> {
        Set(transfers.filter { $0.type == .deposit }.map(\.id))
    }
}
